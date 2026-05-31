# Migration Authoring Guide

HubAssist uses [TypeORM migrations](https://typeorm.io/migrations) as the **only** mechanism for schema changes in staging and production. `synchronize: true` is disabled for all environments except `test`.

---

## Table of Contents

1. [Quick-start commands](#quick-start-commands)
2. [Workflow overview](#workflow-overview)
3. [Writing a migration](#writing-a-migration)
4. [Expand / contract pattern](#expand--contract-pattern)
5. [Running migrations in CI / CD](#running-migrations-in-ci--cd)
6. [Running migrations in Docker Compose](#running-migrations-in-docker-compose)
7. [Reverting a migration](#reverting-a-migration)
8. [Migration lint rules](#migration-lint-rules)
9. [Kubernetes health probes](#kubernetes-health-probes)

---

## Quick-start commands

```bash
# Generate a migration from entity diff (always review before committing)
npm run migration:generate -- src/migrations/AddHubLocationColumn

# Create an empty migration file (for data migrations or manual DDL)
npm run migration:create -- src/migrations/BackfillHubSlugs

# Apply all pending migrations
npm run migration:run

# Roll back the most recent migration
npm run migration:revert

# Show applied / pending status
npm run migration:show

# Lint all migration files (checks down() and filename format)
npm run migration:lint
```

> **Note:** Migration filenames are automatically prefixed with a 13-digit Unix timestamp by the TypeORM CLI. You supply only the human-readable suffix, e.g. `AddHubLocationColumn`.

---

## Workflow overview

```
1. Edit entity  →  2. Generate migration  →  3. Review SQL  →  4. Commit
       ↓
5. CI runs migration:lint  →  6. CI runs migration:run on test DB
       ↓
7. Deploy: migrate service runs migration:run  →  8. Backend starts
```

**Rule:** No direct `ALTER TABLE` or schema changes outside a migration file. All DDL goes through `up()` / `down()`.

---

## Writing a migration

### Generated migration (preferred for entity changes)

```bash
npm run migration:generate -- src/migrations/AddWorkspaceFloorPlan
```

TypeORM diffs the current entity definitions against the last applied migration and generates the SQL automatically. **Always review the generated file** — the diff can miss edge cases like renamed columns (which appear as DROP + ADD).

### Manual migration (for data migrations or complex DDL)

```bash
npm run migration:create -- src/migrations/BackfillWorkspaceSlugs
```

This creates an empty skeleton. Fill in both `up()` and `down()`.

### Skeleton

```typescript
import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddWorkspaceFloorPlan1748500000000 implements MigrationInterface {
  name = 'AddWorkspaceFloorPlan1748500000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "workspaces"
      ADD COLUMN "floorPlan" character varying
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "workspaces"
      DROP COLUMN "floorPlan"
    `);
  }
}
```

### Rules

| Rule | Reason |
|------|--------|
| Always implement `down()` | Enables `migration:revert` in incidents |
| Use `CONCURRENTLY` for indexes | Avoids table locks in production |
| Set `transaction = false` when using `CONCURRENTLY` | PostgreSQL forbids `CREATE INDEX CONCURRENTLY` inside a transaction |
| Never rename a column in one step | Use expand/contract (see below) |
| Filename: `<timestamp>-<PascalCaseDescription>.ts` | Required by migration lint |

---

## Expand / contract pattern

Zero-downtime deployments require that the new app version and the old app version can run against the same schema simultaneously during a rolling deploy.

### Renaming a column (example: `name` → `displayName`)

**Phase 1 — Expand** (deploy with old + new code both working)

```typescript
// migration: AddDisplayNameColumn
public async up(queryRunner: QueryRunner): Promise<void> {
  // Add new column, copy data
  await queryRunner.query(`ALTER TABLE "workspaces" ADD COLUMN "displayName" character varying`);
  await queryRunner.query(`UPDATE "workspaces" SET "displayName" = "name"`);
}

public async down(queryRunner: QueryRunner): Promise<void> {
  await queryRunner.query(`ALTER TABLE "workspaces" DROP COLUMN "displayName"`);
}
```

**Phase 2 — Migrate code** — update all application code to write to both columns, read from `displayName`.

**Phase 3 — Contract** (after old version is fully retired)

```typescript
// migration: DropLegacyNameColumn
public async up(queryRunner: QueryRunner): Promise<void> {
  await queryRunner.query(`ALTER TABLE "workspaces" DROP COLUMN "name"`);
}

public async down(queryRunner: QueryRunner): Promise<void> {
  await queryRunner.query(`ALTER TABLE "workspaces" ADD COLUMN "name" character varying`);
  await queryRunner.query(`UPDATE "workspaces" SET "name" = "displayName"`);
}
```

---

## Running migrations in CI / CD

The CI pipeline (`.github/workflows/ci.yml`) runs `migration:run` against the test database **before** the e2e suite. This validates that:

- All migration files are syntactically correct.
- `up()` produces the expected schema on a fresh database.
- The e2e tests pass against the migrated schema.

The `migration:lint` step runs in the lint job and fails the build if any migration is missing a `down()` or has a timestamp-only filename.

---

## Running migrations in Docker Compose

`docker-compose.yml` includes a dedicated `migrate` service that runs `migration:run` and exits before the `backend` service starts:

```yaml
migrate:
  build: ./backend
  command: npm run migration:run
  depends_on:
    db:
      condition: service_healthy
  restart: "no"

backend:
  depends_on:
    migrate:
      condition: service_completed_successfully
```

This guarantees the schema is always current before the app accepts traffic.

---

## Reverting a migration

```bash
# Reverts the most recently applied migration (calls down())
npm run migration:revert

# To revert multiple steps, run the command repeatedly
npm run migration:revert  # step N
npm run migration:revert  # step N-1
```

> **Warning:** Reverting in production should be a last resort. Prefer a forward-fix migration when possible.

---

## Migration lint rules

`npm run migration:lint` (also runs in CI) enforces:

1. **`down()` must be implemented** — empty stubs fail the check.
2. **Filename format** — must be `<13-digit-timestamp>-<PascalCaseDescription>.ts`.
3. **Class name** — must include a human-readable description beyond the timestamp.

---

## Kubernetes health probes

The backend exposes three health endpoints used by Kubernetes:

### Liveness probe — `/api/v1/health/live`

Returns `200 OK` as long as the Node.js process is running. Never checks external dependencies.

```yaml
livenessProbe:
  httpGet:
    path: /api/v1/health/live
    port: 3001
  initialDelaySeconds: 10
  periodSeconds: 15
  failureThreshold: 3
  timeoutSeconds: 2
```

### Readiness probe — `/api/v1/health/ready`

Returns `200 OK` when PostgreSQL and Redis are reachable. Returns `503` otherwise — the load balancer stops routing traffic to the pod until it recovers.

```yaml
readinessProbe:
  httpGet:
    path: /api/v1/health/ready
    port: 3001
  initialDelaySeconds: 15
  periodSeconds: 10
  failureThreshold: 3
  successThreshold: 1
  timeoutSeconds: 5
```

### Deep check — `/api/v1/health/deep` (admin only)

Checks all dependencies: PostgreSQL, Redis, Stellar RPC, SMTP, Cloudinary. Requires a valid JWT with `admin` role. Not suitable for k8s probes — use for monitoring dashboards and on-call runbooks.

### Health response schema

```jsonc
// GET /api/v1/health/ready — 200 OK
{
  "status": "ok",
  "info": {
    "database": { "status": "up" },
    "redis":    { "status": "up" }
  },
  "error": {},
  "details": {
    "database": { "status": "up" },
    "redis":    { "status": "up" }
  }
}

// GET /api/v1/health/ready — 503 Service Unavailable
{
  "status": "error",
  "info":  { "redis": { "status": "up" } },
  "error": { "database": { "status": "down", "error": "Connection refused" } },
  "details": {
    "database": { "status": "down", "error": "Connection refused" },
    "redis":    { "status": "up" }
  }
}

// GET /api/v1/health/live — 200 OK (always)
{
  "status": "ok",
  "timestamp": "2026-05-30T12:00:00.000Z",
  "uptime": 3600,
  "pid": 1,
  "memory": {
    "heapUsedMb": 128,
    "heapTotalMb": 256,
    "rssMb": 180
  }
}
```

Optional services (Redis, SMTP, Cloudinary, Stellar) report `"status": "skipped"` in `info` when their credentials are not configured, rather than failing the check.

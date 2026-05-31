#!/usr/bin/env node
/**
 * Migration lint script.
 *
 * Checks every migration file in src/migrations/ for:
 *   1. A `down()` method implementation (not just an empty stub).
 *   2. A human-readable description in the class name (not timestamp-only).
 *   3. Filename format: <timestamp>-<PascalCaseDescription>.ts
 *
 * Exit code 0 = all checks pass.
 * Exit code 1 = one or more violations found.
 */

const fs = require('fs');
const path = require('path');

const MIGRATIONS_DIR = path.join(__dirname, '..', 'src', 'migrations');
const FILENAME_RE = /^\d{13}-[A-Z][A-Za-z0-9]+\.ts$/;

let hasErrors = false;

function error(file, msg) {
  console.error(`[migration-lint] ❌  ${file}: ${msg}`);
  hasErrors = true;
}

function info(file, msg) {
  console.log(`[migration-lint] ✅  ${file}: ${msg}`);
}

const files = fs
  .readdirSync(MIGRATIONS_DIR)
  .filter((f) => f.endsWith('.ts') && !f.endsWith('.spec.ts'));

if (files.length === 0) {
  console.log('[migration-lint] No migration files found — skipping.');
  process.exit(0);
}

for (const file of files) {
  const filePath = path.join(MIGRATIONS_DIR, file);
  const content = fs.readFileSync(filePath, 'utf8');

  // 1. Filename format check
  if (!FILENAME_RE.test(file)) {
    error(
      file,
      `Filename must match <13-digit-timestamp>-<PascalCaseDescription>.ts (got "${file}")`,
    );
  }

  // 2. down() must exist and not be an empty stub
  const downMatch = content.match(/async\s+down\s*\([^)]*\)\s*:\s*Promise<void>\s*\{([^}]*)\}/s);
  if (!downMatch) {
    error(file, 'Missing down() method — all migrations must be reversible.');
  } else {
    const body = downMatch[1].trim();
    if (body === '' || body === '// TODO' || body === '// TODO: implement') {
      error(file, 'down() method is empty or a stub — implement the rollback logic.');
    } else {
      info(file, 'down() is implemented.');
    }
  }

  // 3. Class name must contain a human-readable description beyond the timestamp
  const classMatch = content.match(/class\s+([A-Za-z0-9_]+)\s+implements/);
  if (classMatch) {
    const className = classMatch[1];
    // Strip trailing timestamp digits — description must remain
    const withoutTimestamp = className.replace(/\d{10,}$/, '');
    if (withoutTimestamp.length < 3) {
      error(
        file,
        `Class name "${className}" must include a human-readable description, not just a timestamp.`,
      );
    } else {
      info(file, `Class name "${className}" looks good.`);
    }
  }
}

if (hasErrors) {
  console.error('\n[migration-lint] Migration lint FAILED. Fix the issues above before committing.');
  process.exit(1);
} else {
  console.log('\n[migration-lint] All migration checks passed.');
  process.exit(0);
}

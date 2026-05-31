import { DataSource } from 'typeorm';
import { config } from 'dotenv';
import * as path from 'path';

// Load .env for CLI usage outside the NestJS DI container
config();

/**
 * TypeORM DataSource used exclusively by the TypeORM CLI
 * (migration:run, migration:revert, migration:generate, migration:show).
 *
 * The NestJS app uses database.config.ts via TypeOrmModule.forRootAsync().
 * Keep both in sync when adding new options.
 */
export default new DataSource({
  type: 'postgres',
  url: process.env.DATABASE_URL,
  // Entities: resolve from project root so the CLI works from any cwd
  entities: [path.join(__dirname, '..', '**', '*.entity{.ts,.js}')],
  // Migrations: always point at the TypeScript source so ts-node can run them
  migrations: [path.join(__dirname, '..', 'migrations', '*{.ts,.js}')],
  synchronize: false,
});

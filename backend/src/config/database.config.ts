import { registerAs } from '@nestjs/config';
import { TypeOrmModuleOptions } from '@nestjs/typeorm';

export default registerAs('database', (): TypeOrmModuleOptions => ({
  type: 'postgres',
  url: process.env.DATABASE_URL,
  autoLoadEntities: true,
  // synchronize is ONLY allowed in the test environment.
  // All schema changes in development, staging, and production must go
  // through TypeORM migrations (see docs/migrations.md).
  synchronize: process.env.NODE_ENV === 'test',
  migrations: ['dist/migrations/*.js'],
  // Automatically run pending migrations on startup in production so that
  // the schema is always current before the app accepts traffic.
  migrationsRun: process.env.NODE_ENV === 'production',
}));

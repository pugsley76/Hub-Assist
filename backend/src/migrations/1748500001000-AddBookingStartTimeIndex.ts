import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Migration: AddBookingStartTimeIndex
 *
 * Adds a B-tree index on `bookings.startTime` to support the revenue report
 * date-range filter (`WHERE booking.startTime >= :start AND booking.startTime < :end`).
 *
 * Without this index the revenue query degrades to a full table scan as the
 * bookings table grows. The CONCURRENTLY option avoids locking in production.
 */
export class AddBookingStartTimeIndex1748500001000 implements MigrationInterface {
  name = 'AddBookingStartTimeIndex1748500001000';
  transaction = false; // required for CONCURRENTLY

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE INDEX CONCURRENTLY IF NOT EXISTS "idx_bookings_starttime"
      ON "bookings" ("startTime")
    `);

    // Composite index for the revenue report's most common filter combination:
    // date range + status (e.g. Confirmed bookings in January)
    await queryRunner.query(`
      CREATE INDEX CONCURRENTLY IF NOT EXISTS "idx_bookings_status_starttime"
      ON "bookings" ("status", "startTime")
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX CONCURRENTLY IF EXISTS "idx_bookings_status_starttime"`);
    await queryRunner.query(`DROP INDEX CONCURRENTLY IF EXISTS "idx_bookings_starttime"`);
  }
}

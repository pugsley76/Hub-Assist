import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Migration: AddProfilePictureUrls
 *
 * 1. Adds `profilePictureUrls` JSONB column to `users`.
 * 2. Migrates existing `profilePicture` string values into the new JSONB
 *    column as `{ thumbnail, avatar, full }` all pointing to the same legacy
 *    URL (best-effort; no Cloudinary re-upload needed for old records).
 * 3. The old `profilePicture` column is kept for backward compatibility and
 *    will be populated with the `avatar` variant URL going forward.
 */
export class AddProfilePictureUrls1748500000000 implements MigrationInterface {
  name = 'AddProfilePictureUrls1748500000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // 1. Add the new JSONB column (nullable so existing rows are unaffected)
    await queryRunner.query(`
      ALTER TABLE "users"
      ADD COLUMN IF NOT EXISTS "profilePictureUrls" jsonb
    `);

    // 2. Migrate existing single-URL rows into the JSONB structure.
    //    All three variants point to the original URL as a safe fallback;
    //    the next upload will replace them with properly-sized Cloudinary URLs.
    await queryRunner.query(`
      UPDATE "users"
      SET "profilePictureUrls" = jsonb_build_object(
        'thumbnail', "profilePicture",
        'avatar',    "profilePicture",
        'full',      "profilePicture"
      )
      WHERE "profilePicture" IS NOT NULL
        AND "profilePictureUrls" IS NULL
    `);

    // 3. Add a GIN index on the JSONB column for fast key-based lookups
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_users_profile_picture_urls"
      ON "users" USING GIN ("profilePictureUrls")
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS "idx_users_profile_picture_urls"`);
    await queryRunner.query(`ALTER TABLE "users" DROP COLUMN IF EXISTS "profilePictureUrls"`);
  }
}

import { MigrationInterface, QueryRunner } from "typeorm";

export class VisitMediaUploadKey1800000000022 implements MigrationInterface {
  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE visit_media ADD COLUMN upload_key uuid;
      CREATE UNIQUE INDEX visit_media_upload_key
        ON visit_media (tenant_id, visit_id, upload_key)
        WHERE upload_key IS NOT NULL;
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DROP INDEX visit_media_upload_key;
      ALTER TABLE visit_media DROP COLUMN upload_key;
    `);
  }
}

import { MigrationInterface, QueryRunner } from "typeorm";

// The media worker never receives direct access to any tenant-owned table.
export class MediaReconciliation1800000000010 implements MigrationInterface {
  async up(q: QueryRunner): Promise<void> {
    const schemaName = (await q.query("SELECT current_schema() AS name"))[0]
      .name as string;
    const schema = `"${schemaName.replace(/"/g, '""')}"`;
    await q.query(`
      CREATE FUNCTION media_key_is_referenced(p_key text) RETURNS boolean
      LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
      BEGIN
        IF p_key IS NULL OR p_key !~ '^[a-f0-9]{64}$' THEN
          RAISE EXCEPTION 'invalid media storage key';
        END IF;
        RETURN EXISTS (
          SELECT 1 FROM ${schema}.media_asset WHERE storage_key=p_key
        );
      END $$;
      REVOKE ALL ON FUNCTION media_key_is_referenced(text) FROM PUBLIC;
    `);
  }

  async down(): Promise<void> {
    throw new Error(
      "Media reconciliation rollback is unsafe; use a reviewed forward fix",
    );
  }
}

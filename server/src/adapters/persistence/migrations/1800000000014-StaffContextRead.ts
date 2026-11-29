import { MigrationInterface, QueryRunner } from "typeorm";

export class StaffContextRead1800000000014 implements MigrationInterface {
  async up(q: QueryRunner): Promise<void> {
    const name = (await q.query("SELECT current_schema() AS name"))[0]
      .name as string;
    const schema = `"${name.replace(/"/g, '""')}"`;
    await q.query(`
      CREATE FUNCTION tenant_staff_read_allowed(p_hash text,p_location bigint)
      RETURNS boolean LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $$
        SELECT EXISTS (
          SELECT 1 FROM ${schema}.auth_session s
          JOIN ${schema}.app_user u ON u.id=s.user_id
          JOIN ${schema}.actor a ON a.app_user_id=u.id AND a.kind='tenant_user'
          JOIN ${schema}.tenant_membership m ON m.user_id=u.id
          JOIN ${schema}.tenant t ON t.id=m.tenant_id
          JOIN ${schema}.membership_location ml ON ml.tenant_id=m.tenant_id AND ml.membership_id=m.id
          JOIN ${schema}.location l ON l.tenant_id=ml.tenant_id AND l.id=ml.location_id
          WHERE s.access_token_hash=p_hash AND s.revoked_at IS NULL
            AND s.expires_at>clock_timestamp() AND s.access_expires_at>clock_timestamp()
            AND u.status='active' AND NOT u.must_change_password
            AND a.id=NULLIF(current_setting('app.actor_id',true),'')::bigint
            AND t.id=NULLIF(current_setting('app.tenant_id',true),'')::bigint
            AND t.status='active' AND m.status='active'
            AND ml.deleted_at IS NULL AND l.id=p_location AND l.status='active'
        )
      $$;
      REVOKE ALL ON FUNCTION tenant_staff_read_allowed(text,bigint) FROM PUBLIC;
    `);
  }
  async down(): Promise<void> {
    throw new Error(
      "Staff context read rollback requires a reviewed forward fix",
    );
  }
}

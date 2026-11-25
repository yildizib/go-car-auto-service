import { MigrationInterface, QueryRunner } from "typeorm";
export class StaffContext1800000000013 implements MigrationInterface {
  async up(q: QueryRunner): Promise<void> {
    const name = (await q.query("SELECT current_schema() AS name"))[0]
      .name as string;
    const schema = `"${name.replace(/"/g, '""')}"`;
    await q.query(`
      CREATE FUNCTION staff_context_tenants(p_hash text) RETURNS TABLE(id bigint,name text)
      LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $$
        SELECT t.id,t.name FROM ${schema}.auth_session s JOIN ${schema}.app_user u ON u.id=s.user_id
        JOIN ${schema}.tenant_membership m ON m.user_id=u.id JOIN ${schema}.tenant t ON t.id=m.tenant_id
        WHERE s.access_token_hash=p_hash AND s.revoked_at IS NULL AND s.expires_at>clock_timestamp()
          AND s.access_expires_at>clock_timestamp() AND u.status='active' AND NOT u.must_change_password
          AND m.status='active' AND t.status='active' ORDER BY t.name,t.id
      $$;
      CREATE FUNCTION staff_context_locations(p_hash text,p_tenant bigint) RETURNS TABLE(id bigint,name text)
      LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $$
        SELECT l.id,l.name FROM ${schema}.auth_session s JOIN ${schema}.app_user u ON u.id=s.user_id
        JOIN ${schema}.tenant_membership m ON m.user_id=u.id JOIN ${schema}.tenant t ON t.id=m.tenant_id
        JOIN ${schema}.membership_location ml ON ml.tenant_id=m.tenant_id AND ml.membership_id=m.id
        JOIN ${schema}.location l ON l.tenant_id=ml.tenant_id AND l.id=ml.location_id
        WHERE s.access_token_hash=p_hash AND s.revoked_at IS NULL AND s.expires_at>clock_timestamp()
          AND s.access_expires_at>clock_timestamp() AND u.status='active' AND NOT u.must_change_password
          AND t.id=p_tenant AND t.status='active' AND m.status='active' AND ml.deleted_at IS NULL AND l.status='active'
        ORDER BY l.name,l.id
      $$;
      CREATE FUNCTION staff_context_selection(p_hash text,p_tenant bigint,p_location bigint)
      RETURNS TABLE(tenant_id bigint,tenant_name text,location_id bigint,location_name text,actor_id bigint)
      LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $$
        SELECT t.id,t.name,l.id,l.name,a.id FROM ${schema}.auth_session s JOIN ${schema}.app_user u ON u.id=s.user_id
        JOIN ${schema}.actor a ON a.app_user_id=u.id AND a.kind='tenant_user'
        JOIN ${schema}.tenant_membership m ON m.user_id=u.id JOIN ${schema}.tenant t ON t.id=m.tenant_id
        JOIN ${schema}.membership_location ml ON ml.tenant_id=m.tenant_id AND ml.membership_id=m.id
        JOIN ${schema}.location l ON l.tenant_id=ml.tenant_id AND l.id=ml.location_id
        WHERE s.access_token_hash=p_hash AND s.revoked_at IS NULL AND s.expires_at>clock_timestamp()
          AND s.access_expires_at>clock_timestamp() AND u.status='active' AND NOT u.must_change_password
          AND t.id=p_tenant AND t.status='active' AND m.status='active' AND ml.deleted_at IS NULL AND l.id=p_location AND l.status='active'
      $$;
      CREATE FUNCTION tenant_assert_staff_session(p_hash text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
      DECLARE session_id bigint;
      BEGIN
        SELECT s.id INTO session_id FROM ${schema}.auth_session s JOIN ${schema}.app_user u ON u.id=s.user_id
          JOIN ${schema}.actor a ON a.app_user_id=u.id AND a.kind='tenant_user'
          JOIN ${schema}.tenant_membership m ON m.user_id=u.id JOIN ${schema}.tenant t ON t.id=m.tenant_id
          JOIN ${schema}.membership_location ml ON ml.tenant_id=m.tenant_id AND ml.membership_id=m.id
          JOIN ${schema}.location l ON l.tenant_id=ml.tenant_id AND l.id=ml.location_id
          WHERE s.access_token_hash=p_hash AND s.revoked_at IS NULL AND u.status='active' AND NOT u.must_change_password
          AND a.id=NULLIF(current_setting('app.actor_id',true),'')::bigint
          AND t.id=NULLIF(current_setting('app.tenant_id',true),'')::bigint AND t.status='active' AND m.status='active'
          AND ml.deleted_at IS NULL AND l.id=NULLIF(current_setting('app.location_id',true),'')::bigint AND l.status='active'
          FOR SHARE OF s,u,m,ml,l,t;
        IF session_id IS NULL OR NOT EXISTS (SELECT 1 FROM ${schema}.auth_session s WHERE s.id=session_id
          AND s.revoked_at IS NULL AND s.expires_at>clock_timestamp() AND s.access_expires_at>clock_timestamp())
          THEN RAISE EXCEPTION 'staff session or selection unavailable'; END IF;
      END $$;
      REVOKE ALL ON FUNCTION staff_context_tenants(text),staff_context_locations(text,bigint),staff_context_selection(text,bigint,bigint),tenant_assert_staff_session(text) FROM PUBLIC;
    `);
  }
  async down(): Promise<void> {
    throw new Error("Staff context rollback requires a reviewed forward fix");
  }
}

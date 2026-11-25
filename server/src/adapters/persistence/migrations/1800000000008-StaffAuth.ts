import { MigrationInterface, QueryRunner } from "typeorm";
export class StaffAuth1800000000008 implements MigrationInterface {
  async up(q: QueryRunner): Promise<void> {
    const schemaName = (await q.query("SELECT current_schema() AS name"))[0]
      .name as string;
    const schema = `"${schemaName.replace(/"/g, '""')}"`;
    await q.query(`CREATE FUNCTION staff_has_active_membership(user_id bigint) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
      SELECT EXISTS (SELECT 1 FROM ${schema}.tenant_membership m JOIN ${schema}.tenant t ON t.id=m.tenant_id
        WHERE m.user_id=$1 AND m.status='active' AND t.status='active')
      $$; REVOKE ALL ON FUNCTION staff_has_active_membership(bigint) FROM PUBLIC`);
    await q.query(`CREATE FUNCTION record_authentication_event(p_actor_id bigint,p_tenant_id bigint,p_action text,p_request_id uuid) RETURNS void
      LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
      DECLARE identity_kind text; identity_name text; membership_id bigint; event_time timestamptz;
      BEGIN
        event_time:=NULLIF(current_setting('app.event_time',true),'')::timestamptz;
        IF p_action IS NULL OR p_action NOT IN ('auth.success','auth.failure') OR p_actor_id IS NULL OR p_request_id IS NULL OR event_time IS NULL
          THEN RAISE EXCEPTION 'invalid authentication audit context'; END IF;
        SELECT a.kind,COALESCE(m.display_name,u.login_name,p.login_name,a.system_key),m.id INTO identity_kind,identity_name,membership_id
          FROM ${schema}.actor a LEFT JOIN ${schema}.app_user u ON u.id=a.app_user_id
          LEFT JOIN ${schema}.platform_admin p ON p.id=a.platform_admin_id
          LEFT JOIN ${schema}.tenant_membership m ON m.user_id=a.app_user_id AND m.tenant_id=p_tenant_id
          WHERE a.id=p_actor_id;
        IF identity_kind IS NULL OR identity_name IS NULL OR
          (identity_kind='tenant_user' AND p_tenant_id IS NOT NULL AND membership_id IS NULL) OR
          (identity_kind='platform_admin' AND p_tenant_id IS NOT NULL) OR
          (identity_kind='system' AND p_action<>'auth.failure')
          THEN RAISE EXCEPTION 'authentication audit scope mismatch'; END IF;
        INSERT INTO ${schema}.audit_event(tenant_id,action,subject_type,subject_id,actor_name_snapshot,request_id,created_at,created_by)
          VALUES (p_tenant_id,p_action,'actor',p_actor_id,identity_name,p_request_id,event_time,p_actor_id);
      END $$;
      REVOKE ALL ON FUNCTION record_authentication_event(bigint,bigint,text,uuid) FROM PUBLIC`);
    await q.query(`ALTER TABLE auth_session ADD COLUMN access_token_hash text, ADD COLUMN access_expires_at timestamptz,
      ADD CONSTRAINT auth_access_pair CHECK ((access_token_hash IS NULL)=(access_expires_at IS NULL));
      CREATE UNIQUE INDEX auth_session_refresh_hash_unique ON auth_session (refresh_token_hash);
      CREATE UNIQUE INDEX auth_session_access_hash_unique ON auth_session (access_token_hash) WHERE access_token_hash IS NOT NULL;`);
  }
  async down(): Promise<void> {
    throw new Error(
      "Staff authentication rollback is unsafe; use a reviewed forward fix",
    );
  }
}

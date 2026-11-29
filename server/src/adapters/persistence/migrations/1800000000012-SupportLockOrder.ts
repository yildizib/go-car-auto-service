import { MigrationInterface, QueryRunner } from "typeorm";

export class SupportLockOrder1800000000012 implements MigrationInterface {
  async up(q: QueryRunner): Promise<void> {
    const schemaName = (await q.query("SELECT current_schema() AS name"))[0]
      .name as string;
    const schema = `"${schemaName.replace(/"/g, '""')}"`;
    await q.query(`
      CREATE OR REPLACE FUNCTION support_tenant_summary(p_access_token text, p_support_id bigint, p_request_id uuid, p_event_time timestamptz)
      RETURNS TABLE (id bigint, name text, status text, default_locale text)
      LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
      DECLARE session_row ${schema}.platform_session%ROWTYPE;
        admin_row ${schema}.platform_admin%ROWTYPE;
        support_row ${schema}.support_session%ROWTYPE;
        actor_id bigint; checked_at timestamptz; candidate_session_id bigint; candidate_admin_id bigint; token_hash text;
      BEGIN
        IF p_access_token IS NULL OR p_access_token !~ '^[A-Za-z0-9_-]{43}$'
          OR p_support_id IS NULL OR p_support_id <= 0 OR p_request_id IS NULL
          OR p_event_time IS NULL OR NOT isfinite(p_event_time) THEN
          RAISE EXCEPTION 'Support session unavailable';
        END IF;
        -- Candidate identifies the administrator only; it never authorizes a read.
        -- Hash the bearer in the database and revalidate it after both locks.
        token_hash := encode(sha256(convert_to(p_access_token,'UTF8')),'hex');
        SELECT s.id,s.platform_admin_id INTO candidate_session_id,candidate_admin_id
          FROM ${schema}.platform_session s WHERE s.access_token_hash=token_hash;
        IF NOT FOUND THEN RAISE EXCEPTION 'Support session unavailable'; END IF;
        -- All platform paths lock administrator, session, then support session.
        SELECT p.* INTO admin_row FROM ${schema}.platform_admin p
          WHERE p.id=candidate_admin_id FOR SHARE;
        IF NOT FOUND THEN RAISE EXCEPTION 'Support session unavailable'; END IF;
        SELECT s.* INTO session_row FROM ${schema}.platform_session s
          WHERE s.id=candidate_session_id AND s.platform_admin_id=admin_row.id
            AND s.access_token_hash=token_hash FOR SHARE;
        IF NOT FOUND THEN RAISE EXCEPTION 'Support session unavailable'; END IF;
        SELECT s.* INTO support_row FROM ${schema}.support_session s
          WHERE s.id=p_support_id AND s.platform_admin_id=admin_row.id FOR SHARE;
        IF NOT FOUND THEN RAISE EXCEPTION 'Support session unavailable'; END IF;
        -- Clock is sampled after every lock wait; transaction_timestamp is stale.
        checked_at := clock_timestamp();
        IF admin_row.status <> 'active' OR session_row.revoked_at IS NOT NULL
          OR session_row.access_expires_at IS NULL OR session_row.access_expires_at <= checked_at
          OR session_row.expires_at <= checked_at OR support_row.ended_at IS NOT NULL
          OR support_row.expires_at <= checked_at OR NULLIF(btrim(support_row.reason),'') IS NULL
          OR abs(extract(epoch FROM (p_event_time - checked_at))) > 300 THEN
          RAISE EXCEPTION 'Support session unavailable';
        END IF;
        SELECT a.id INTO actor_id FROM ${schema}.actor a
          WHERE a.kind='platform_admin' AND a.platform_admin_id=admin_row.id;
        IF actor_id IS NULL THEN RAISE EXCEPTION 'Support session unavailable'; END IF;
        INSERT INTO ${schema}.audit_event(tenant_id,support_session_id,action,subject_type,subject_id,reason,actor_name_snapshot,request_id,created_at,created_by)
          VALUES (support_row.tenant_id,support_row.id,'support.read','tenant',support_row.tenant_id,support_row.reason,admin_row.login_name,p_request_id,p_event_time,actor_id);
        RETURN QUERY SELECT t.id,t.name,t.status,t.default_locale FROM ${schema}.tenant t WHERE t.id=support_row.tenant_id;
        IF NOT FOUND THEN RAISE EXCEPTION 'Support session unavailable'; END IF;
      END $$;
    `);
  }
  async down(): Promise<void> {
    throw new Error(
      "Support lock-order rollback is unsafe; revoke execution and use a reviewed forward fix",
    );
  }
}

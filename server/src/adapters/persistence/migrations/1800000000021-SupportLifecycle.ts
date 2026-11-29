import { MigrationInterface, QueryRunner } from "typeorm";

export class SupportLifecycle1800000000021 implements MigrationInterface {
  async up(q: QueryRunner): Promise<void> {
    const name = (await q.query("SELECT current_schema() AS name"))[0]
      .name as string;
    const schema = `"${name.replace(/"/g, '""')}"`;
    await q.query(`
      CREATE FUNCTION support_session_lifecycle(
        p_token text, p_operation text, p_tenant bigint, p_support bigint,
        p_reason text, p_minutes integer, p_limit integer, p_offset integer,
        p_request uuid, p_time timestamptz
      ) RETURNS TABLE (id bigint, tenant_id bigint, reason text,
        created_at timestamptz, expires_at timestamptz, ended_at timestamptz)
      LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
      DECLARE a ${schema}.platform_admin%ROWTYPE;
        s ${schema}.platform_session%ROWTYPE;
        target ${schema}.support_session%ROWTYPE;
        sid bigint; aid bigint; actor_id bigint; hashed text; checked timestamptz; target_found boolean;
      BEGIN
        IF p_token IS NULL OR p_token !~ '^[A-Za-z0-9_-]{43}$'
          OR p_request IS NULL OR p_time IS NULL OR NOT isfinite(p_time)
          OR p_operation IS NULL OR p_operation NOT IN ('open','list','end')
          OR (p_operation='open' AND
            (p_tenant IS NULL OR p_tenant<=0 OR p_support IS NOT NULL
             OR p_reason IS NULL OR p_reason !~ '[^[:space:]]' OR length(p_reason)>1000
             OR p_minutes IS NULL OR p_minutes NOT BETWEEN 1 AND 60
             OR p_limit IS NOT NULL OR p_offset IS NOT NULL))
          OR (p_operation='list' AND
            ((p_tenant IS NOT NULL AND p_tenant<=0) OR p_support IS NOT NULL
             OR p_reason IS NOT NULL OR p_minutes IS NOT NULL OR p_limit IS NULL
             OR p_limit NOT BETWEEN 1 AND 100 OR p_offset IS NULL
             OR p_offset NOT BETWEEN 0 AND 1000000))
          OR (p_operation='end' AND
            (p_tenant IS NOT NULL OR p_support IS NULL OR p_support<=0
             OR p_reason IS NOT NULL OR p_minutes IS NOT NULL
             OR p_limit IS NOT NULL OR p_offset IS NOT NULL))
          THEN RAISE EXCEPTION 'Invalid support request' USING ERRCODE='22023'; END IF;
        hashed:=encode(sha256(convert_to(p_token,'UTF8')),'hex');
        SELECT x.id,x.platform_admin_id INTO sid,aid FROM ${schema}.platform_session x
          WHERE x.access_token_hash=hashed;
        IF NOT FOUND THEN RAISE EXCEPTION 'Session unavailable' USING ERRCODE='28000'; END IF;
        SELECT x.* INTO a FROM ${schema}.platform_admin x WHERE x.id=aid FOR SHARE;
        IF NOT FOUND THEN RAISE EXCEPTION 'Session unavailable' USING ERRCODE='28000'; END IF;
        SELECT x.* INTO s FROM ${schema}.platform_session x
          WHERE x.id=sid AND x.platform_admin_id=a.id AND x.access_token_hash=hashed FOR SHARE;
        IF NOT FOUND THEN RAISE EXCEPTION 'Session unavailable' USING ERRCODE='28000'; END IF;
        IF p_operation='end' THEN
          SELECT x.* INTO target FROM ${schema}.support_session x
            WHERE x.id=p_support AND x.platform_admin_id=a.id FOR UPDATE;
          target_found:=FOUND;
        END IF;
        checked:=clock_timestamp();
        IF a.status<>'active' OR s.revoked_at IS NOT NULL OR s.access_expires_at IS NULL
          OR s.access_expires_at<=checked OR s.expires_at<=checked
          OR abs(extract(epoch FROM (p_time-checked)))>300
          THEN RAISE EXCEPTION 'Session unavailable' USING ERRCODE='28000'; END IF;
        IF p_operation='end' AND NOT target_found THEN
          RAISE EXCEPTION 'Support session unavailable' USING ERRCODE='P0002';
        END IF;
        SELECT x.id INTO actor_id FROM ${schema}.actor x
          WHERE x.kind='platform_admin' AND x.platform_admin_id=a.id;
        IF actor_id IS NULL THEN RAISE EXCEPTION 'Session unavailable' USING ERRCODE='28000'; END IF;
        IF p_operation='list' THEN
          RETURN QUERY SELECT x.id,x.tenant_id,x.reason,x.created_at,x.expires_at,x.ended_at
            FROM ${schema}.support_session x WHERE x.platform_admin_id=a.id
              AND (p_tenant IS NULL OR x.tenant_id=p_tenant)
            ORDER BY x.id LIMIT p_limit OFFSET p_offset;
        ELSIF p_operation='open' THEN
          IF NOT EXISTS (SELECT 1 FROM ${schema}.tenant x WHERE x.id=p_tenant) THEN
            RAISE EXCEPTION 'Tenant unavailable' USING ERRCODE='P0002';
          END IF;
          PERFORM set_config('app.actor_id',actor_id::text,true),
            set_config('app.request_id',p_request::text,true),
            set_config('app.event_time',p_time::text,true),
            set_config('app.action','support.open',true),
            set_config('app.reason',btrim(p_reason),true),
            set_config('app.tenant_id',p_tenant::text,true);
          INSERT INTO ${schema}.support_session(tenant_id,platform_admin_id,reason,expires_at,created_at,created_by)
            VALUES(p_tenant,a.id,btrim(p_reason),checked+make_interval(mins=>p_minutes),p_time,actor_id)
            RETURNING * INTO target;
          RETURN QUERY SELECT target.id,target.tenant_id,target.reason,target.created_at,target.expires_at,target.ended_at;
        ELSE
          IF target.ended_at IS NOT NULL OR target.expires_at<=checked THEN
            RAISE EXCEPTION 'Support session unavailable' USING ERRCODE='P0001';
          END IF;
          PERFORM set_config('app.actor_id',actor_id::text,true),
            set_config('app.request_id',p_request::text,true),
            set_config('app.event_time',p_time::text,true),
            set_config('app.action','support.end',true),
            set_config('app.reason',target.reason,true),
            set_config('app.tenant_id',target.tenant_id::text,true);
          UPDATE ${schema}.support_session x SET ended_at=p_time,updated_at=p_time,
            updated_by=actor_id,version=x.version+1 WHERE x.id=target.id RETURNING * INTO target;
          RETURN QUERY SELECT target.id,target.tenant_id,target.reason,target.created_at,target.expires_at,target.ended_at;
        END IF;
      END $$;
      REVOKE ALL ON FUNCTION support_session_lifecycle(text,text,bigint,bigint,text,integer,integer,integer,uuid,timestamptz) FROM PUBLIC;
    `);
  }

  async down(): Promise<void> {
    throw new Error(
      "Support lifecycle rollback is unsafe; use a reviewed forward fix",
    );
  }
}

import { MigrationInterface, QueryRunner } from "typeorm";

export class PlatformTenantDirectory1800000000019 implements MigrationInterface {
  async up(q: QueryRunner): Promise<void> {
    const name = (await q.query("SELECT current_schema() AS name"))[0]
      .name as string;
    const schema = `"${name.replace(/"/g, '""')}"`;
    await q.query(`
      CREATE FUNCTION platform_tenant_directory(p_token text,p_id bigint,p_limit integer,p_offset integer)
      RETURNS TABLE (id bigint,name text,status text,default_locale text)
      LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
      DECLARE session_row ${schema}.platform_session%ROWTYPE;
        admin_row ${schema}.platform_admin%ROWTYPE; checked_at timestamptz;
        candidate_session_id bigint; candidate_admin_id bigint; token_hash text;
      BEGIN
        IF p_token IS NULL OR p_token !~ '^[A-Za-z0-9_-]{43}$'
          OR (p_id IS NOT NULL AND p_id<=0) OR p_limit IS NULL
          OR p_limit NOT BETWEEN 1 AND 100 OR p_offset IS NULL
          OR p_offset NOT BETWEEN 0 AND 1000000
          THEN RAISE EXCEPTION 'Platform session unavailable' USING ERRCODE='28000'; END IF;
        token_hash:=encode(sha256(convert_to(p_token,'UTF8')),'hex');
        SELECT s.id,s.platform_admin_id INTO candidate_session_id,candidate_admin_id
          FROM ${schema}.platform_session s WHERE s.access_token_hash=token_hash;
        IF NOT FOUND THEN RAISE EXCEPTION 'Platform session unavailable' USING ERRCODE='28000'; END IF;
        SELECT a.* INTO admin_row FROM ${schema}.platform_admin a
          WHERE a.id=candidate_admin_id FOR SHARE;
        IF NOT FOUND THEN RAISE EXCEPTION 'Platform session unavailable' USING ERRCODE='28000'; END IF;
        SELECT s.* INTO session_row FROM ${schema}.platform_session s
          WHERE s.id=candidate_session_id AND s.platform_admin_id=admin_row.id
            AND s.access_token_hash=token_hash FOR SHARE;
        IF NOT FOUND THEN RAISE EXCEPTION 'Platform session unavailable' USING ERRCODE='28000'; END IF;
        checked_at:=clock_timestamp();
        IF admin_row.status<>'active' OR session_row.revoked_at IS NOT NULL
          OR session_row.access_expires_at IS NULL OR session_row.access_expires_at<=checked_at
          OR session_row.expires_at<=checked_at
          THEN RAISE EXCEPTION 'Platform session unavailable' USING ERRCODE='28000'; END IF;
        RETURN QUERY SELECT t.id,t.name,t.status,t.default_locale FROM ${schema}.tenant t
          WHERE p_id IS NULL OR t.id=p_id ORDER BY t.id LIMIT p_limit OFFSET p_offset;
      END $$;
      REVOKE ALL ON FUNCTION platform_tenant_directory(text,bigint,integer,integer) FROM PUBLIC;
      CREATE FUNCTION platform_tenant_create(p_token text,p_request uuid,p_time timestamptz,
        p_name text,p_locale text,p_location text,p_login text,p_admin text,p_hash text)
      RETURNS TABLE (id bigint,name text,status text,default_locale text)
      LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
      DECLARE s ${schema}.platform_session%ROWTYPE; a ${schema}.platform_admin%ROWTYPE;
        sid bigint; aid bigint; actor bigint; tid bigint; uid bigint; mid bigint;
        lid bigint; rid bigint; admin_role bigint; hashed text; checked timestamptz;
        role_name text;
        operational text[] := ARRAY[
          'appointment.read','appointment.create','appointment.update','appointment.cancel',
          'customer.read','customer.create','customer.update',
          'vehicle.read','vehicle.create','vehicle.update_open',
          'visit.read','visit.create','visit.update_open',
          'checklist.apply','checklist.update','operation.create','operation.update_open',
          'operation.void_open','media.add','media.void_open','history.read'];
      BEGIN
        IF p_token IS NULL OR p_token !~ '^[A-Za-z0-9_-]{43}$' OR p_request IS NULL
          OR p_time IS NULL OR NOT isfinite(p_time)
          OR p_name IS NULL OR length(p_name) NOT BETWEEN 1 AND 200 OR p_name<>btrim(p_name) OR p_name ~ '[[:cntrl:]]'
          OR p_locale IS NULL OR p_locale NOT IN ('tr','en','es')
          OR p_location IS NULL OR length(p_location) NOT BETWEEN 1 AND 200 OR p_location<>btrim(p_location) OR p_location ~ '[[:cntrl:]]'
          OR p_login IS NULL OR length(p_login) NOT BETWEEN 1 AND 128 OR p_login<>btrim(p_login) OR p_login ~ '[[:cntrl:]]'
          OR p_admin IS NULL OR length(p_admin) NOT BETWEEN 1 AND 200 OR p_admin<>btrim(p_admin) OR p_admin ~ '[[:cntrl:]]'
          OR p_hash IS NULL OR p_hash !~ '^scrypt[$]131072[$]8[$]1[$][A-Za-z0-9_-]{22}[$][A-Za-z0-9_-]{43}$'
          THEN RAISE EXCEPTION 'Provisioning unavailable' USING ERRCODE='22023'; END IF;
        hashed:=encode(sha256(convert_to(p_token,'UTF8')),'hex');
        SELECT x.id,x.platform_admin_id INTO sid,aid FROM ${schema}.platform_session x WHERE x.access_token_hash=hashed;
        IF NOT FOUND THEN RAISE EXCEPTION 'Platform session unavailable' USING ERRCODE='28000'; END IF;
        SELECT x.* INTO a FROM ${schema}.platform_admin x WHERE x.id=aid FOR SHARE;
        IF NOT FOUND THEN RAISE EXCEPTION 'Platform session unavailable' USING ERRCODE='28000'; END IF;
        SELECT x.* INTO s FROM ${schema}.platform_session x
          WHERE x.id=sid AND x.platform_admin_id=a.id AND x.access_token_hash=hashed FOR SHARE;
        IF NOT FOUND THEN RAISE EXCEPTION 'Platform session unavailable' USING ERRCODE='28000'; END IF;
        checked:=clock_timestamp();
        IF a.status<>'active' OR s.revoked_at IS NOT NULL OR s.access_expires_at IS NULL
          OR s.access_expires_at<=checked OR s.expires_at<=checked
          OR abs(extract(epoch FROM (p_time-checked)))>300
          THEN RAISE EXCEPTION 'Platform session unavailable' USING ERRCODE='28000'; END IF;
        SELECT x.id INTO actor FROM ${schema}.actor x WHERE x.kind='platform_admin' AND x.platform_admin_id=a.id;
        IF actor IS NULL THEN RAISE EXCEPTION 'Platform session unavailable' USING ERRCODE='28000'; END IF;
        PERFORM set_config('app.actor_id',actor::text,true),set_config('app.request_id',p_request::text,true),
          set_config('app.event_time',p_time::text,true),set_config('app.action','tenant.provision',true),
          set_config('app.tenant_id','',true),set_config('app.reason','',true);
        INSERT INTO ${schema}.tenant(name,status,default_locale,created_at,created_by)
          VALUES(p_name,'active',p_locale,p_time,actor) RETURNING tenant.id INTO tid;
        PERFORM set_config('app.tenant_id',tid::text,true);
        INSERT INTO ${schema}.app_user(login_name,password_hash,must_change_password,temp_password_expires_at,status,created_at,created_by)
          VALUES(p_login,p_hash,true,p_time+interval '24 hours','active',p_time,actor) RETURNING app_user.id INTO uid;
        INSERT INTO ${schema}.actor(kind,app_user_id,created_at) VALUES('tenant_user',uid,p_time);
        INSERT INTO ${schema}.location(tenant_id,name,status,created_at,created_by)
          VALUES(tid,p_location,'active',p_time,actor) RETURNING location.id INTO lid;
        INSERT INTO ${schema}.tenant_membership(tenant_id,user_id,display_name,status,created_at,created_by)
          VALUES(tid,uid,p_admin,'active',p_time,actor) RETURNING tenant_membership.id INTO mid;
        FOREACH role_name IN ARRAY ARRAY['Tenant Admin','Reception','Technician','Chief'] LOOP
          INSERT INTO ${schema}.tenant_role(tenant_id,name,protected_admin,status,created_at,created_by)
            VALUES(tid,role_name,role_name='Tenant Admin','active',p_time,actor) RETURNING tenant_role.id INTO rid;
          IF role_name='Tenant Admin' THEN admin_role:=rid; END IF;
          INSERT INTO ${schema}.role_permission(tenant_id,role_id,permission_key,created_at,created_by)
            SELECT tid,rid,p.permission_key,p_time,actor FROM ${schema}.permission_definition p
            WHERE role_name='Tenant Admin' OR p.permission_key=ANY(operational)
              OR (role_name='Chief' AND p.permission_key IN ('visit.close','visit.cancel'));
        END LOOP;
        INSERT INTO ${schema}.membership_role(tenant_id,membership_id,role_id,created_at,created_by)
          VALUES(tid,mid,admin_role,p_time,actor);
        INSERT INTO ${schema}.membership_location(tenant_id,membership_id,location_id,created_at,created_by)
          VALUES(tid,mid,lid,p_time,actor);
        RETURN QUERY SELECT t.id,t.name,t.status,t.default_locale FROM ${schema}.tenant t WHERE t.id=tid;
      END $$;
      REVOKE ALL ON FUNCTION platform_tenant_create(text,uuid,timestamptz,text,text,text,text,text,text) FROM PUBLIC;
    `);
  }

  async down(): Promise<void> {
    throw new Error(
      "Platform directory rollback requires a reviewed forward fix",
    );
  }
}

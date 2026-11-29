import { MigrationInterface, QueryRunner } from "typeorm";

export class TenantUserAdministration1800000000015 implements MigrationInterface {
  async up(q: QueryRunner): Promise<void> {
    const name = (await q.query("SELECT current_schema() AS name"))[0]
      .name as string;
    const schema = `"${name.replace(/"/g, '""')}"`;
    await q.query(`
      CREATE FUNCTION tenant_create_user(p_login text,p_hash text,p_expiry timestamptz,p_name text)
      RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
      DECLARE t bigint; a bigint; ts timestamptz; u bigint; m bigint;
      BEGIN
        t:=NULLIF(current_setting('app.tenant_id',true),'')::bigint;
        a:=NULLIF(current_setting('app.actor_id',true),'')::bigint;
        ts:=NULLIF(current_setting('app.event_time',true),'')::timestamptz;
        IF t IS NULL OR a IS NULL OR ts IS NULL OR NOT ${schema}.tenant_has_permission('user.manage',NULL)
          OR p_login IS NULL OR length(p_login) NOT BETWEEN 1 AND 128 OR p_login<>btrim(p_login)
          OR p_name IS NULL OR length(p_name) NOT BETWEEN 1 AND 200 OR p_name<>btrim(p_name)
          OR p_hash IS NULL OR p_hash !~ '^scrypt\\$131072\\$8\\$1\\$[A-Za-z0-9_-]{22}\\$[A-Za-z0-9_-]{43}$'
          OR p_expiry IS NULL OR p_expiry<=ts OR p_expiry>ts+interval '24 hours'
          THEN RAISE EXCEPTION 'user provisioning unavailable'; END IF;
        INSERT INTO ${schema}.app_user(login_name,password_hash,must_change_password,temp_password_expires_at,status,created_at,created_by)
          VALUES(p_login,p_hash,true,p_expiry,'active',ts,a) RETURNING id INTO u;
        INSERT INTO ${schema}.actor(kind,app_user_id,created_at) VALUES('tenant_user',u,ts);
        INSERT INTO ${schema}.tenant_membership(tenant_id,user_id,display_name,status,created_at,created_by)
          VALUES(t,u,p_name,'active',ts,a) RETURNING id INTO m;
        RETURN m;
      END $$;
      CREATE FUNCTION tenant_reset_user_password(p_membership bigint,p_hash text,p_expiry timestamptz)
      RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
      DECLARE t bigint; a bigint; ts timestamptz; u bigint;
      BEGIN
        t:=NULLIF(current_setting('app.tenant_id',true),'')::bigint;
        a:=NULLIF(current_setting('app.actor_id',true),'')::bigint;
        ts:=NULLIF(current_setting('app.event_time',true),'')::timestamptz;
        IF t IS NULL OR a IS NULL OR ts IS NULL OR NOT ${schema}.tenant_has_permission('user.manage',NULL)
          OR p_hash IS NULL OR p_hash !~ '^scrypt\\$131072\\$8\\$1\\$[A-Za-z0-9_-]{22}\\$[A-Za-z0-9_-]{43}$'
          OR p_expiry IS NULL OR p_expiry<=ts OR p_expiry>ts+interval '24 hours'
          THEN RAISE EXCEPTION 'credential update unavailable'; END IF;
        SELECT m.user_id INTO u FROM ${schema}.tenant_membership m WHERE m.tenant_id=t AND m.id=p_membership;
        IF u IS NULL THEN RETURN false; END IF;
        PERFORM 1 FROM ${schema}.app_user WHERE id=u FOR UPDATE;
        IF EXISTS (SELECT 1 FROM ${schema}.tenant_membership m WHERE m.user_id=u AND m.tenant_id<>t)
          THEN RETURN false; END IF;
        UPDATE ${schema}.app_user SET password_hash=p_hash,must_change_password=true,temp_password_expires_at=p_expiry,
          updated_at=ts,updated_by=a,version=version+1 WHERE id=u AND status='active';
        IF NOT FOUND THEN RETURN false; END IF;
        UPDATE ${schema}.auth_session SET revoked_at=ts,updated_at=ts,updated_by=a,version=version+1
          WHERE user_id=u AND revoked_at IS NULL;
        RETURN true;
      END $$;
      REVOKE ALL ON FUNCTION tenant_create_user(text,text,timestamptz,text),tenant_reset_user_password(bigint,text,timestamptz) FROM PUBLIC;
    `);
  }
  async down(): Promise<void> {
    throw new Error(
      "Tenant user administration rollback requires a reviewed forward fix",
    );
  }
}

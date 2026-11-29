import { MigrationInterface, QueryRunner } from "typeorm";

export class TenantSettings1800000000016 implements MigrationInterface {
  async up(q: QueryRunner): Promise<void> {
    const name = (await q.query("SELECT current_schema() AS name"))[0]
      .name as string;
    const schema = `"${name.replace(/"/g, '""')}"`;
    await q.query(`
      CREATE FUNCTION tenant_settings_read()
      RETURNS TABLE (id bigint, name text, default_locale text, status text, version bigint)
      LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
      DECLARE t bigint;
      BEGIN
        t:=NULLIF(current_setting('app.tenant_id',true),'')::bigint;
        IF t IS NULL OR NOT ${schema}.tenant_has_permission('tenant.settings',NULL)
          THEN RAISE EXCEPTION 'settings unavailable'; END IF;
        RETURN QUERY SELECT x.id,x.name,x.default_locale,x.status,x.version
          FROM ${schema}.tenant x WHERE x.id=t;
      END $$;
      CREATE FUNCTION tenant_settings_update(p_version bigint,p_name text,p_locale text)
      RETURNS TABLE (id bigint, name text, default_locale text, status text, version bigint)
      LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
      DECLARE t bigint; a bigint; ts timestamptz;
      BEGIN
        t:=NULLIF(current_setting('app.tenant_id',true),'')::bigint;
        a:=NULLIF(current_setting('app.actor_id',true),'')::bigint;
        ts:=NULLIF(current_setting('app.event_time',true),'')::timestamptz;
        IF t IS NULL OR a IS NULL OR ts IS NULL
          OR NULLIF(current_setting('app.action',true),'') IS NULL
          OR NOT ${schema}.tenant_context_location()
          OR NOT ${schema}.tenant_has_permission('tenant.settings',NULL)
          OR p_version IS NULL OR p_version<1
          OR p_name IS NULL OR length(p_name) NOT BETWEEN 1 AND 200 OR p_name<>btrim(p_name)
          OR p_locale IS NULL OR p_locale NOT IN ('tr','en','es')
          THEN RAISE EXCEPTION 'settings unavailable'; END IF;
        RETURN QUERY UPDATE ${schema}.tenant x
          SET name=p_name,default_locale=p_locale,version=x.version+1,
              updated_at=ts,updated_by=a
          WHERE x.id=t AND x.version=p_version
          RETURNING x.id,x.name,x.default_locale,x.status,x.version;
      END $$;
      REVOKE ALL ON FUNCTION tenant_settings_read(),tenant_settings_update(bigint,text,text) FROM PUBLIC;
    `);
  }

  async down(): Promise<void> {
    throw new Error("Tenant settings rollback requires a reviewed forward fix");
  }
}

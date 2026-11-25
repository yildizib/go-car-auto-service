import { MigrationInterface, QueryRunner } from "typeorm";

const auditableTables = [
  "actor",
  "tenant",
  "location",
  "app_user",
  "auth_session",
  "tenant_membership",
  "membership_location",
  "tenant_role",
  "membership_role",
  "permission_definition",
  "role_permission",
  "platform_admin",
  "platform_session",
  "support_session",
  "customer",
  "customer_contact",
  "vehicle",
  "vehicle_customer",
  "appointment",
  "service_visit",
  "visit_handover",
  "checklist_template",
  "template_revision",
  "template_item",
  "service_operation",
  "operation_checklist_item",
  "operation_part",
  "media_asset",
  "visit_media",
  "intake_capture",
];

export class AuditWritePath1800000000006 implements MigrationInterface {
  async up(q: QueryRunner): Promise<void> {
    const schemaName = (await q.query("SELECT current_schema() AS name"))[0]
      .name as string;
    const schema = `"${schemaName.replace(/"/g, '""')}"`;
    await q.query(`
      CREATE FUNCTION audit_row_change() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
      DECLARE old_data jsonb; new_data jsonb; row_data jsonb; safe_old jsonb; safe_new jsonb;
        tenant bigint; location bigint; visit bigint; support bigint; actor bigint; req uuid; event_time timestamptz;
        event_action text; event_reason text; actor_name text; key text; item record;
      BEGIN
        IF TG_OP <> 'INSERT' THEN old_data:=to_jsonb(OLD); END IF;
        IF TG_OP <> 'DELETE' THEN new_data:=to_jsonb(NEW); END IF;
        row_data:=COALESCE(new_data,old_data);
        actor:=NULLIF(current_setting('app.actor_id',true),'')::bigint;
        req:=NULLIF(current_setting('app.request_id',true),'')::uuid;
        event_time:=NULLIF(current_setting('app.event_time',true),'')::timestamptz;
        event_action:=NULLIF(current_setting('app.action',true),'');
        event_reason:=NULLIF(current_setting('app.reason',true),'');
        IF actor IS NULL OR req IS NULL OR event_time IS NULL OR event_action IS NULL
          THEN RAISE EXCEPTION 'audit context required'; END IF;
        tenant:=NULLIF(current_setting('app.tenant_id',true),'')::bigint;
        IF row_data ? 'tenant_id' THEN
          tenant:=(row_data->>'tenant_id')::bigint;
          IF tenant IS DISTINCT FROM NULLIF(current_setting('app.tenant_id',true),'')::bigint
            THEN RAISE EXCEPTION 'audit tenant context mismatch'; END IF;
        END IF;
        SELECT COALESCE(m.display_name,u.login_name,p.login_name,a.system_key) INTO actor_name
          FROM ${schema}.actor a LEFT JOIN ${schema}.app_user u ON u.id=a.app_user_id
          LEFT JOIN ${schema}.platform_admin p ON p.id=a.platform_admin_id
          LEFT JOIN ${schema}.tenant_membership m ON m.user_id=a.app_user_id AND m.tenant_id=tenant
          WHERE a.id=actor;
        IF actor_name IS NULL THEN RAISE EXCEPTION 'unknown audit actor'; END IF;
        IF TG_TABLE_NAME='support_session' THEN support:=(row_data->>'id')::bigint; END IF;
        IF row_data ? 'location_id' THEN location:=(row_data->>'location_id')::bigint; END IF;
        IF TG_TABLE_NAME='service_visit' THEN visit:=(row_data->>'id')::bigint;
        ELSIF row_data ? 'visit_id' THEN visit:=(row_data->>'visit_id')::bigint;
        ELSIF TG_TABLE_NAME IN ('operation_part','operation_checklist_item') THEN
          SELECT visit_id INTO visit FROM ${schema}.service_operation WHERE tenant_id=tenant AND id=(row_data->>'operation_id')::bigint;
        END IF;
        IF visit IS NOT NULL THEN SELECT location_id INTO location FROM ${schema}.service_visit WHERE tenant_id=tenant AND id=visit; END IF;
        IF TG_OP='UPDATE' AND row_data ? 'deleted_at' AND TG_TABLE_NAME NOT IN ('membership_role','membership_location','role_permission') THEN
          IF old_data->>'deleted_at' IS NULL AND new_data->>'deleted_at' IS NOT NULL THEN event_action:='delete';
          ELSIF old_data->>'deleted_at' IS NOT NULL AND new_data->>'deleted_at' IS NULL THEN event_action:='restore'; END IF;
        END IF;
        IF old_data IS NOT NULL THEN
          safe_old:='{}'::jsonb;
          FOR item IN SELECT * FROM jsonb_each(old_data) LOOP
            key:=item.key; IF key NOT IN ('password_hash','refresh_token_hash','storage_key') AND key !~* '(secret|token|credential)'  THEN safe_old:=safe_old || jsonb_build_object(key,item.value); END IF;
          END LOOP;
        END IF;
        IF new_data IS NOT NULL THEN
          safe_new:='{}'::jsonb;
          FOR item IN SELECT * FROM jsonb_each(new_data) LOOP
            key:=item.key; IF key NOT IN ('password_hash','refresh_token_hash','storage_key') AND key !~* '(secret|token|credential)'  THEN safe_new:=safe_new || jsonb_build_object(key,item.value); END IF;
          END LOOP;
        END IF;
        INSERT INTO ${schema}.audit_event (tenant_id,location_id,visit_id,support_session_id,action,subject_type,subject_id,before_data,after_data,reason,actor_name_snapshot,request_id,created_at,created_by)
          VALUES (tenant,location,visit,support,event_action,TG_TABLE_NAME,(row_data->>'id')::bigint,safe_old,safe_new,event_reason,actor_name,req,event_time,actor);
        RETURN COALESCE(NEW,OLD);
      END $$;
      REVOKE ALL ON FUNCTION audit_row_change() FROM PUBLIC;
    `);
    await q.query(
      "CREATE TRIGGER prevent_hard_delete BEFORE DELETE ON support_session FOR EACH ROW EXECUTE FUNCTION protect_business_history()",
    );
    for (const table of auditableTables)
      await q.query(
        `CREATE TRIGGER audit_row_change AFTER INSERT OR UPDATE OR DELETE ON ${table} FOR EACH ROW EXECUTE FUNCTION audit_row_change()`,
      );
  }
  async down(): Promise<void> {
    throw new Error(
      "Audit trigger rollback is unsafe; use a reviewed forward fix",
    );
  }
}

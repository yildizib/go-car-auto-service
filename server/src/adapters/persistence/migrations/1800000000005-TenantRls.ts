import { MigrationInterface, QueryRunner } from "typeorm";

const tables = [
  "location",
  "tenant_membership",
  "membership_location",
  "tenant_role",
  "membership_role",
  "role_permission",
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
  "audit_event",
];

export class TenantRls1800000000005 implements MigrationInterface {
  async up(q: QueryRunner): Promise<void> {
    const schemaName = (await q.query("SELECT current_schema() AS name"))[0]
      .name as string;
    const schema = `"${schemaName.replace(/"/g, '""')}"`;
    await q.query(`
      CREATE OR REPLACE FUNCTION lock_visit_parents() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
      DECLARE trusted boolean;
      BEGIN
        SELECT r.rolsuper OR r.rolbypassrls OR pg_has_role(session_user,c.relowner,'USAGE') INTO trusted
          FROM pg_roles r JOIN pg_class c ON c.oid=TG_RELID WHERE r.rolname=session_user;
        IF NOT trusted AND (NEW.tenant_id IS DISTINCT FROM NULLIF(current_setting('app.tenant_id',true),'')::bigint
          OR NEW.location_id IS DISTINCT FROM NULLIF(current_setting('app.location_id',true),'')::bigint
          OR NOT ${schema}.tenant_context_member() OR NOT ${schema}.tenant_context_location())
        THEN RAISE EXCEPTION 'unauthorized transfer destination'; END IF;
        IF NEW.appointment_id IS NOT NULL THEN
          PERFORM 1 FROM ${schema}.appointment WHERE tenant_id=NEW.tenant_id AND id=NEW.appointment_id AND location_id=NEW.location_id FOR UPDATE;
          IF NOT FOUND THEN RAISE EXCEPTION 'appointment not found'; END IF;
        END IF;
        IF NEW.previous_visit_id IS NOT NULL THEN
          PERFORM 1 FROM ${schema}.service_visit WHERE tenant_id=NEW.tenant_id AND id=NEW.previous_visit_id FOR UPDATE;
          IF NOT FOUND THEN RAISE EXCEPTION 'previous visit not found'; END IF;
        END IF;
        RETURN NEW;
      END $$;
      CREATE FUNCTION tenant_context_member() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
        SELECT EXISTS (SELECT 1 FROM ${schema}.tenant_membership m JOIN ${schema}.actor a ON a.app_user_id=m.user_id
          JOIN ${schema}.app_user u ON u.id=m.user_id
          WHERE m.tenant_id=NULLIF(current_setting('app.tenant_id',true),'')::bigint
          AND a.id=NULLIF(current_setting('app.actor_id',true),'')::bigint AND a.kind='tenant_user'
          AND m.status='active' AND u.status='active')
      $$;
      CREATE FUNCTION tenant_context_location() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
        SELECT EXISTS (SELECT 1 FROM ${schema}.membership_location ml JOIN ${schema}.tenant_membership m ON m.tenant_id=ml.tenant_id AND m.id=ml.membership_id
          JOIN ${schema}.actor a ON a.app_user_id=m.user_id JOIN ${schema}.app_user u ON u.id=m.user_id
          JOIN ${schema}.location l ON l.tenant_id=ml.tenant_id AND l.id=ml.location_id
          WHERE ml.tenant_id=NULLIF(current_setting('app.tenant_id',true),'')::bigint
          AND a.id=NULLIF(current_setting('app.actor_id',true),'')::bigint AND a.kind='tenant_user'
          AND m.status='active' AND u.status='active' AND ml.deleted_at IS NULL AND l.status='active'
          AND ml.location_id=NULLIF(current_setting('app.location_id',true),'')::bigint)
      $$;
      REVOKE ALL ON FUNCTION tenant_context_member(), tenant_context_location() FROM PUBLIC;
      CREATE FUNCTION enforce_tenant_actor_time() RETURNS trigger LANGUAGE plpgsql AS $$
      DECLARE data jsonb := to_jsonb(NEW); prior jsonb; event_time timestamptz; actor bigint; privileged boolean;
      BEGIN
        SELECT r.rolsuper OR r.rolbypassrls OR pg_has_role(current_user, c.relowner, 'USAGE') INTO privileged
          FROM pg_roles r JOIN pg_class c ON c.oid=TG_RELID WHERE r.rolname=current_user;
        IF privileged THEN RETURN NEW; END IF;
        actor := NULLIF(current_setting('app.actor_id',true),'')::bigint;
        event_time := NULLIF(current_setting('app.event_time',true),'')::timestamptz;
        IF actor IS NULL OR event_time IS NULL THEN RAISE EXCEPTION 'missing tenant actor or event time'; END IF;
        IF TG_OP='INSERT' THEN
          IF (data->>'created_by')::bigint IS DISTINCT FROM actor OR (data->>'created_at')::timestamptz IS DISTINCT FROM event_time
            OR (data ? 'updated_at' AND (data->>'updated_at' IS NOT NULL OR data->>'updated_by' IS NOT NULL))
            OR (data ? 'deleted_at' AND (data->>'deleted_at' IS NOT NULL OR data->>'deleted_by' IS NOT NULL))
          THEN RAISE EXCEPTION 'invalid server creation metadata'; END IF;
        ELSE
          prior := to_jsonb(OLD);
          IF data ? 'updated_at' AND ((data->>'updated_by')::bigint IS DISTINCT FROM actor OR (data->>'updated_at')::timestamptz IS DISTINCT FROM event_time)
          THEN RAISE EXCEPTION 'invalid server update metadata'; END IF;
          IF data ? 'deleted_at' AND (data->>'deleted_at',data->>'deleted_by') IS DISTINCT FROM (prior->>'deleted_at',prior->>'deleted_by')
            AND data->>'deleted_at' IS NOT NULL AND ((data->>'deleted_by')::bigint IS DISTINCT FROM actor OR (data->>'deleted_at')::timestamptz IS DISTINCT FROM event_time)
          THEN RAISE EXCEPTION 'invalid server deletion metadata'; END IF;
        END IF;
        RETURN NEW;
      END $$;
    `);
    const scope = `tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::bigint
      AND NULLIF(current_setting('app.actor_id', true), '') IS NOT NULL
      AND NULLIF(current_setting('app.request_id', true), '') IS NOT NULL AND ${schema}.tenant_context_member()`;
    const write = `NULLIF(current_setting('app.action', true), '') IS NOT NULL
      AND NULLIF(current_setting('app.event_time', true), '') IS NOT NULL
      AND ${schema}.tenant_context_location()`;
    const location: Record<string, string> = {
      appointment: `location_id = NULLIF(current_setting('app.location_id',true),'')::bigint`,
      service_visit: `location_id = NULLIF(current_setting('app.location_id',true),'')::bigint`,
      visit_handover: `EXISTS (SELECT 1 FROM service_visit v WHERE v.tenant_id=visit_handover.tenant_id AND v.id=visit_handover.visit_id AND v.location_id=NULLIF(current_setting('app.location_id',true),'')::bigint)`,
      service_operation: `EXISTS (SELECT 1 FROM service_visit v WHERE v.tenant_id=service_operation.tenant_id AND v.id=service_operation.visit_id AND v.location_id=NULLIF(current_setting('app.location_id',true),'')::bigint)`,
      visit_media: `EXISTS (SELECT 1 FROM service_visit v WHERE v.tenant_id=visit_media.tenant_id AND v.id=visit_media.visit_id AND v.location_id=NULLIF(current_setting('app.location_id',true),'')::bigint)`,
      intake_capture: `EXISTS (SELECT 1 FROM service_visit v WHERE v.tenant_id=intake_capture.tenant_id AND v.id=intake_capture.visit_id AND v.location_id=NULLIF(current_setting('app.location_id',true),'')::bigint)`,
      operation_part: `EXISTS (SELECT 1 FROM service_operation o JOIN service_visit v ON v.tenant_id=o.tenant_id AND v.id=o.visit_id WHERE o.tenant_id=operation_part.tenant_id AND o.id=operation_part.operation_id AND v.location_id=NULLIF(current_setting('app.location_id',true),'')::bigint)`,
      operation_checklist_item: `EXISTS (SELECT 1 FROM service_operation o JOIN service_visit v ON v.tenant_id=o.tenant_id AND v.id=o.visit_id WHERE o.tenant_id=operation_checklist_item.tenant_id AND o.id=operation_checklist_item.operation_id AND v.location_id=NULLIF(current_setting('app.location_id',true),'')::bigint)`,
    };
    for (const table of tables) {
      const allowedWrite = `${scope} AND (${write}) AND (${location[table] ?? "true"})`;
      await q.query(`ALTER TABLE ${table} ENABLE ROW LEVEL SECURITY`);
      await q.query(
        `CREATE TRIGGER enforce_tenant_actor_time BEFORE INSERT OR UPDATE ON ${table} FOR EACH ROW EXECUTE FUNCTION enforce_tenant_actor_time()`,
      );
      await q.query(
        `CREATE POLICY tenant_read ON ${table} FOR SELECT USING (${scope})`,
      );
      await q.query(
        `CREATE POLICY tenant_insert ON ${table} FOR INSERT WITH CHECK (${allowedWrite})`,
      );
      await q.query(
        `CREATE POLICY tenant_update ON ${table} FOR UPDATE USING (${allowedWrite}) WITH CHECK (${allowedWrite})`,
      );
      await q.query(
        `CREATE POLICY tenant_delete ON ${table} FOR DELETE USING (${allowedWrite})`,
      );
    }
  }
  async down(q: QueryRunner): Promise<void> {
    const exposed = await q.query(
      `SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
       WHERE n.nspname=current_schema() AND c.relkind='r' AND c.relname=ANY($1)
       AND EXISTS (SELECT 1 FROM aclexplode(COALESCE(c.relacl,acldefault('r',c.relowner))) a
                   WHERE a.grantee<>c.relowner) LIMIT 1`,
      [tables],
    );
    if (exposed.length)
      throw new Error(
        "Cannot roll back RLS while non-owner table grants remain; revoke grants first or forward-fix",
      );
    for (const table of tables) {
      await q.query(`DROP TRIGGER enforce_tenant_actor_time ON ${table}`);
      for (const policy of [
        "tenant_read",
        "tenant_insert",
        "tenant_update",
        "tenant_delete",
      ])
        await q.query(`DROP POLICY ${policy} ON ${table}`);
      await q.query(`ALTER TABLE ${table} DISABLE ROW LEVEL SECURITY`);
    }
    await q.query(`CREATE OR REPLACE FUNCTION lock_visit_parents() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER AS $$
      BEGIN
        IF NEW.appointment_id IS NOT NULL THEN PERFORM 1 FROM appointment WHERE tenant_id=NEW.tenant_id AND id=NEW.appointment_id FOR UPDATE; END IF;
        IF NEW.previous_visit_id IS NOT NULL THEN PERFORM 1 FROM service_visit WHERE tenant_id=NEW.tenant_id AND id=NEW.previous_visit_id FOR UPDATE; END IF;
        RETURN NEW;
      END $$`);
    await q.query("ALTER FUNCTION lock_visit_parents() RESET ALL");
    await q.query(
      "DROP FUNCTION tenant_context_location(), tenant_context_member(), enforce_tenant_actor_time()",
    );
  }
}

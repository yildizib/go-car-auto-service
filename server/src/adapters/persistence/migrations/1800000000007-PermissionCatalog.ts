import { randomUUID } from "node:crypto";
import { MigrationInterface, QueryRunner } from "typeorm";
// Immutable migration snapshot: later catalog versions must use new migrations.
const V1_KEYS = [
  "appointment.read",
  "appointment.create",
  "appointment.update",
  "appointment.cancel",
  "appointment.delete",
  "customer.read",
  "customer.create",
  "customer.update",
  "customer.delete",
  "vehicle.read",
  "vehicle.create",
  "vehicle.update_open",
  "vehicle.amend_delivered",
  "vehicle.delete",
  "visit.read",
  "visit.create",
  "visit.update_open",
  "visit.close",
  "visit.cancel",
  "visit.amend_closed",
  "checklist.apply",
  "checklist.update",
  "operation.create",
  "operation.update_open",
  "operation.void_open",
  "media.add",
  "media.void_open",
  "history.read",
  "template.manage",
  "user.manage",
  "role.manage",
  "location.manage",
  "tenant.settings",
  "audit.read",
  "trash.read",
  "trash.restore",
];

// Historical snapshot for missing built-in roles; existing same-name roles are never modified.
const V1_OPERATIONAL = V1_KEYS.filter(
  (key) =>
    ![
      "appointment.delete",
      "customer.delete",
      "vehicle.amend_delivered",
      "vehicle.delete",
      "visit.close",
      "visit.cancel",
      "visit.amend_closed",
      "template.manage",
      "user.manage",
      "role.manage",
      "location.manage",
      "tenant.settings",
      "audit.read",
      "trash.read",
      "trash.restore",
    ].includes(key),
);
const V1_DEFAULT_ROLES = [
  { name: "Reception", keys: V1_OPERATIONAL },
  { name: "Technician", keys: V1_OPERATIONAL },
  { name: "Chief", keys: [...V1_OPERATIONAL, "visit.close", "visit.cancel"] },
];

export class PermissionCatalog1800000000007 implements MigrationInterface {
  async up(q: QueryRunner): Promise<void> {
    const rows = await q.query(
      "SELECT id FROM actor WHERE kind='system' AND system_key='system'",
    );
    if (rows.length !== 1) throw new Error("System actor is missing");
    const timestamp = new Date().toISOString();
    await q.query(
      "SELECT set_config('app.actor_id',$1,true), set_config('app.request_id',$2,true), set_config('app.action','permission.catalog.seed',true), set_config('app.event_time',$3,true), set_config('app.tenant_id','',true)",
      [rows[0].id, randomUUID(), timestamp],
    );
    for (const key of V1_KEYS) {
      await q.query(
        "INSERT INTO permission_definition(permission_key,description,created_at,created_by) VALUES ($1,$2,$3,$4) ON CONFLICT (permission_key) DO NOTHING",
        [key, key, timestamp, rows[0].id],
      );
    }
    const protectedRoles =
      await q.query(`SELECT t.id AS tenant_id,r.id AS role_id
      FROM tenant t LEFT JOIN tenant_role r ON r.tenant_id=t.id AND r.protected_admin AND r.status='active' AND r.deleted_at IS NULL
      ORDER BY t.id`);
    for (const row of protectedRoles) {
      if (!row.role_id)
        throw new Error(
          "Existing tenant requires an active protected role before catalog upgrade",
        );
      const members = await q.query(
        `SELECT 1 FROM membership_role mr
        JOIN tenant_membership m ON m.tenant_id=mr.tenant_id AND m.id=mr.membership_id
        JOIN app_user u ON u.id=m.user_id
        WHERE mr.tenant_id=$1 AND mr.role_id=$2 AND mr.deleted_at IS NULL AND m.status='active' AND u.status='active' LIMIT 1`,
        [row.tenant_id, row.role_id],
      );
      if (members.length !== 1)
        throw new Error(
          "Existing tenant requires an active protected administrator before catalog upgrade",
        );
      await q.query(
        "SELECT set_config('app.tenant_id',$1,true),set_config('app.action','permission.catalog.backfill',true)",
        [row.tenant_id],
      );
      for (const key of V1_KEYS)
        await q.query(
          `INSERT INTO role_permission(tenant_id,role_id,permission_key,created_at,created_by)
        VALUES ($1,$2,$3,$4,$5) ON CONFLICT (tenant_id,role_id,permission_key) DO UPDATE
        SET deleted_at=NULL,deleted_by=NULL,updated_at=$4,updated_by=$5,version=role_permission.version+1
        WHERE role_permission.deleted_at IS NOT NULL`,
          [row.tenant_id, row.role_id, key, timestamp, rows[0].id],
        );
      for (const definition of V1_DEFAULT_ROLES) {
        const existing = await q.query(
          "SELECT id FROM tenant_role WHERE tenant_id=$1 AND name=$2 LIMIT 1",
          [row.tenant_id, definition.name],
        );
        if (existing.length) continue;
        const created = await q.query(
          "INSERT INTO tenant_role(tenant_id,name,protected_admin,status,created_at,created_by) VALUES ($1,$2,false,'active',$3,$4) RETURNING id",
          [row.tenant_id, definition.name, timestamp, rows[0].id],
        );
        for (const key of definition.keys)
          await q.query(
            "INSERT INTO role_permission(tenant_id,role_id,permission_key,created_at,created_by) VALUES ($1,$2,$3,$4,$5)",
            [row.tenant_id, created[0].id, key, timestamp, rows[0].id],
          );
      }
    }
    await q.query("SELECT set_config('app.tenant_id','',true)");
    const schemaName = (await q.query("SELECT current_schema() AS name"))[0]
      .name as string;
    const schema = `"${schemaName.replace(/"/g, '""')}"`;
    await q.query(`
      CREATE FUNCTION tenant_has_permission(permission text, wanted_location bigint DEFAULT NULL) RETURNS boolean
      LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
        SELECT EXISTS (
          SELECT 1 FROM ${schema}.tenant_membership m JOIN ${schema}.actor a ON a.app_user_id=m.user_id
          JOIN ${schema}.app_user u ON u.id=m.user_id
          JOIN ${schema}.membership_role mr ON mr.tenant_id=m.tenant_id AND mr.membership_id=m.id AND mr.deleted_at IS NULL
          JOIN ${schema}.tenant_role r ON r.tenant_id=mr.tenant_id AND r.id=mr.role_id AND r.status='active' AND r.deleted_at IS NULL
          JOIN ${schema}.role_permission rp ON rp.tenant_id=r.tenant_id AND rp.role_id=r.id AND rp.deleted_at IS NULL
          WHERE m.tenant_id=NULLIF(current_setting('app.tenant_id',true),'')::bigint
            AND a.id=NULLIF(current_setting('app.actor_id',true),'')::bigint AND a.kind='tenant_user'
            AND NULLIF(current_setting('app.request_id',true),'') IS NOT NULL
            AND m.status='active' AND u.status='active' AND rp.permission_key=permission
            AND (wanted_location IS NULL OR EXISTS (
              SELECT 1 FROM ${schema}.membership_location ml JOIN ${schema}.location l ON l.tenant_id=ml.tenant_id AND l.id=ml.location_id
              WHERE ml.tenant_id=m.tenant_id AND ml.membership_id=m.id AND ml.location_id=wanted_location
                AND ml.deleted_at IS NULL AND l.status='active')))
      $$;
      REVOKE ALL ON FUNCTION tenant_has_permission(text,bigint) FROM PUBLIC;
      CREATE FUNCTION lock_admin_invariant() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
      DECLARE tenant bigint;
      BEGIN
        IF current_setting('transaction_isolation') <> 'read committed' THEN RAISE EXCEPTION 'administrator mutations require read committed isolation'; END IF;
        IF TG_TABLE_NAME='app_user' THEN
          FOR tenant IN SELECT DISTINCT m.tenant_id FROM ${schema}.tenant_membership m WHERE m.user_id=OLD.id ORDER BY m.tenant_id LOOP
            PERFORM pg_advisory_xact_lock(hashtextextended('go-electric-admin:' || tenant::text,0));
          END LOOP;
        ELSIF TG_TABLE_NAME='tenant' THEN
          tenant := NEW.id;
          PERFORM pg_advisory_xact_lock(hashtextextended('go-electric-admin:' || tenant::text,0));
        ELSE
          IF TG_OP='DELETE' THEN tenant := OLD.tenant_id; ELSE tenant := NEW.tenant_id; END IF;
          IF TG_OP='UPDATE' AND OLD.tenant_id IS DISTINCT FROM NEW.tenant_id THEN RAISE EXCEPTION 'tenant identity is immutable'; END IF;
          PERFORM pg_advisory_xact_lock(hashtextextended('go-electric-admin:' || tenant::text,0));
          IF TG_TABLE_NAME='tenant_role' AND TG_OP='DELETE' THEN
            IF OLD.protected_admin THEN RAISE EXCEPTION 'protected role cannot be deleted'; END IF;
          END IF;
          IF TG_TABLE_NAME='tenant_role' AND TG_OP='UPDATE' THEN
            IF OLD.protected_admin AND (NOT NEW.protected_admin OR NEW.status<>'active' OR NEW.deleted_at IS NOT NULL)
            THEN RAISE EXCEPTION 'protected role cannot be deactivated or deleted'; END IF;
          END IF;
        END IF;
        IF TG_OP='DELETE' THEN RETURN OLD; END IF;
        RETURN NEW;
      END $$;
      CREATE FUNCTION assert_admin_invariant(tenant bigint) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
      DECLARE protected_id bigint;
      BEGIN
        SELECT id INTO protected_id FROM ${schema}.tenant_role WHERE tenant_id=tenant AND protected_admin AND status='active' AND deleted_at IS NULL;
        IF protected_id IS NULL THEN RAISE EXCEPTION 'tenant requires a protected administrator role'; END IF;
        IF EXISTS (SELECT 1 FROM ${schema}.permission_definition p WHERE NOT EXISTS (
          SELECT 1 FROM ${schema}.role_permission rp WHERE rp.tenant_id=tenant AND rp.role_id=protected_id AND rp.permission_key=p.permission_key AND rp.deleted_at IS NULL))
        THEN RAISE EXCEPTION 'protected role requires every permission'; END IF;
        IF NOT EXISTS (SELECT 1 FROM ${schema}.membership_role mr
          JOIN ${schema}.tenant_membership m ON m.tenant_id=mr.tenant_id AND m.id=mr.membership_id
          JOIN ${schema}.app_user u ON u.id=m.user_id
          WHERE mr.tenant_id=tenant AND mr.role_id=protected_id AND mr.deleted_at IS NULL AND m.status='active' AND u.status='active')
        THEN RAISE EXCEPTION 'tenant requires an active administrator'; END IF;
      END $$;
      CREATE FUNCTION check_admin_invariant() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
      DECLARE tenant bigint;
      BEGIN
        IF TG_TABLE_NAME='app_user' THEN
          FOR tenant IN SELECT DISTINCT m.tenant_id FROM ${schema}.tenant_membership m WHERE m.user_id=NEW.id LOOP
            PERFORM ${schema}.assert_admin_invariant(tenant);
          END LOOP;
        ELSIF TG_TABLE_NAME='tenant' THEN
          PERFORM ${schema}.assert_admin_invariant(NEW.id);
        ELSE
          IF TG_OP='DELETE' THEN tenant := OLD.tenant_id; ELSE tenant := NEW.tenant_id; END IF;
          PERFORM ${schema}.assert_admin_invariant(tenant);
        END IF;
        RETURN NULL;
      END $$;
      REVOKE ALL ON FUNCTION lock_admin_invariant(), assert_admin_invariant(bigint), check_admin_invariant() FROM PUBLIC;

    `);
    for (const table of [
      "tenant_role",
      "membership_role",
      "tenant_membership",
      "role_permission",
    ]) {
      await q.query(
        `CREATE TRIGGER lock_admin_invariant BEFORE INSERT OR UPDATE OR DELETE ON ${table} FOR EACH ROW EXECUTE FUNCTION lock_admin_invariant()`,
      );
      await q.query(
        `CREATE CONSTRAINT TRIGGER check_admin_invariant AFTER INSERT OR UPDATE OR DELETE ON ${table} DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION check_admin_invariant()`,
      );
    }
    await q.query(
      "CREATE TRIGGER lock_admin_invariant BEFORE INSERT OR UPDATE ON tenant FOR EACH ROW EXECUTE FUNCTION lock_admin_invariant()",
    );
    await q.query(
      "CREATE CONSTRAINT TRIGGER check_admin_invariant AFTER INSERT OR UPDATE ON tenant DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION check_admin_invariant()",
    );
    await q.query(
      `DO $$ DECLARE t bigint; BEGIN FOR t IN SELECT id FROM ${schema}.tenant LOOP PERFORM ${schema}.assert_admin_invariant(t); END LOOP; END $$`,
    );
    await q.query(
      "CREATE TRIGGER lock_admin_invariant BEFORE UPDATE ON app_user FOR EACH ROW EXECUTE FUNCTION lock_admin_invariant()",
    );
    await q.query(
      "CREATE CONSTRAINT TRIGGER check_admin_invariant AFTER UPDATE ON app_user DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION check_admin_invariant()",
    );
  }
  async down(): Promise<void> {
    throw new Error(
      "Permission catalog rollback is unsafe; use a reviewed forward fix",
    );
  }
}

import {
  EntityManager,
  EntityTarget,
  ObjectLiteral,
  Repository,
} from "typeorm";
import { ScopedDataSource } from "../orm/runtime-sources";

const active = new WeakSet<EntityManager>();
const poisoned = new WeakSet<object>();

export function staffRepository<T extends ObjectLiteral>(
  manager: EntityManager,
  entity: EntityTarget<T>,
): Repository<T> {
  if (!active.has(manager) || !manager.queryRunner?.isTransactionActive)
    throw new Error("An active staff transaction is required");
  return manager.getRepository(entity);
}

// PostgreSQL-specific role validation and session cleanup protect preselection
// identity from owner credentials and pooled transaction context leakage.
export async function withStaffTransaction<T>(
  source: ScopedDataSource<"staff">,
  expectedRole: string,
  work: (manager: EntityManager) => Promise<T>,
): Promise<T> {
  if (
    source.role !== "staff" ||
    !expectedRole ||
    poisoned.has(source.dataSource)
  )
    throw new Error("Invalid staff data source");
  const runner = source.dataSource.createQueryRunner();
  let result!: T;
  let failed = false;
  let failure: unknown;
  try {
    await runner.connect();
    if (poisoned.has(source.dataSource))
      throw new Error("Staff data source is unavailable");
    await runner.query("DISCARD ALL");
    await runner.startTransaction("READ COMMITTED");
    const [role] =
      await runner.query(`SELECT current_user AS name, r.rolsuper,r.rolbypassrls,r.rolcreaterole,r.rolcreatedb,r.rolinherit,
      EXISTS (SELECT 1 FROM pg_auth_members m WHERE m.member=r.oid OR m.roleid=r.oid) AS memberships,
      EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname=current_schema() AND pg_has_role(current_user,c.relowner,'USAGE')) AS owns_tables,
      has_schema_privilege(current_user,current_schema(),'CREATE') AS schema_create,
      EXISTS (SELECT 1 FROM pg_namespace n WHERE n.nspname=current_schema() AND pg_has_role(current_user,n.nspowner,'USAGE')) AS owns_schema,
      has_column_privilege(current_user,current_schema() || '.app_user','password_hash','SELECT') AS staff_read,
      has_function_privilege(current_user,current_schema() || '.staff_has_active_membership(bigint)','EXECUTE') AS staff_function,
      has_table_privilege(current_user,current_schema() || '.audit_event','INSERT,UPDATE,DELETE,TRUNCATE') AS audit_insert,
      has_function_privilege(current_user,current_schema() || '.record_authentication_event(bigint,bigint,text,uuid)','EXECUTE') AS audit_function
      FROM pg_roles r WHERE r.rolname=current_user`);
    if (
      !role ||
      role.name !== expectedRole ||
      role.rolsuper ||
      role.rolbypassrls ||
      role.rolcreaterole ||
      role.rolcreatedb ||
      role.rolinherit ||
      role.memberships ||
      role.owns_tables ||
      role.schema_create ||
      role.owns_schema ||
      !role.staff_read ||
      !role.staff_function ||
      !role.audit_function ||
      role.audit_insert
    )
      throw new Error("Unsafe staff database role");
    const columns: Array<{
      table_name: string;
      column_name: string;
      can_select: boolean;
      can_insert: boolean;
      can_update: boolean;
      can_delete: boolean;
    }> =
      await runner.query(`SELECT c.relname AS table_name,a.attname AS column_name,
      has_column_privilege(current_user,c.oid,a.attnum,'SELECT') AS can_select,
      has_column_privilege(current_user,c.oid,a.attnum,'INSERT') AS can_insert,
      has_column_privilege(current_user,c.oid,a.attnum,'UPDATE') AS can_update,
      has_table_privilege(current_user,c.oid,'DELETE,TRUNCATE,REFERENCES,TRIGGER') AS can_delete
      FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
      JOIN pg_attribute a ON a.attrelid=c.oid AND a.attnum>0 AND NOT a.attisdropped
      WHERE n.nspname=current_schema() AND c.relkind IN ('r','p','v','m')`);
    const selects: Record<string, string[] | "*"> = {
      actor: ["id", "kind", "app_user_id", "system_key"],
      app_user: [
        "id",
        "login_name",
        "password_hash",
        "status",
        "must_change_password",
        "temp_password_expires_at",
        "version",
      ],
      auth_session: "*",
    };
    const updates: Record<string, string[] | "*"> = {
      app_user: [
        "password_hash",
        "must_change_password",
        "temp_password_expires_at",
        "updated_at",
        "updated_by",
        "version",
      ],
      auth_session: "*",
    };
    const allowed = (rule: string[] | "*" | undefined, column: string) =>
      rule === "*" || (rule?.includes(column) ?? false);
    if (
      columns.some(
        (c) =>
          c.can_select !== allowed(selects[c.table_name], c.column_name) ||
          c.can_insert !== (c.table_name === "auth_session") ||
          c.can_update !== allowed(updates[c.table_name], c.column_name) ||
          c.can_delete,
      )
    )
      throw new Error("Unsafe staff database column privileges");
    const [functions] =
      await runner.query(`SELECT EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
      WHERE n.nspname=current_schema() AND p.prosecdef AND p.prorettype <> 'pg_catalog.trigger'::regtype
      AND p.oid <> ALL (array_remove(ARRAY[to_regprocedure(current_schema() || '.staff_has_active_membership(bigint)'),
        to_regprocedure(current_schema() || '.record_authentication_event(bigint,bigint,text,uuid)'),
        to_regprocedure(current_schema() || '.staff_context_tenants(text)'),
        to_regprocedure(current_schema() || '.staff_context_locations(text,bigint)'),
        to_regprocedure(current_schema() || '.staff_context_selection(text,bigint,bigint)')], NULL))
      AND has_function_privilege(current_user,p.oid,'EXECUTE')) AS extra`);
    if (functions.extra)
      throw new Error("Unsafe staff database function privileges");
    const sequences: Array<{
      name: string;
      usage: boolean;
      can_select: boolean;
      can_update: boolean;
    }> = await runner.query(`SELECT c.relname AS name,
      has_sequence_privilege(current_user,c.oid,'USAGE') AS usage,
      has_sequence_privilege(current_user,c.oid,'SELECT') AS can_select,
      has_sequence_privilege(current_user,c.oid,'UPDATE') AS can_update
      FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname=current_schema() AND c.relkind='S'`);
    if (
      sequences.some(
        (s) =>
          s.usage !== (s.name === "auth_session_id_seq") ||
          s.can_select ||
          s.can_update,
      )
    )
      throw new Error("Unsafe staff database sequence privileges");
    active.add(runner.manager);
    try {
      result = await work(runner.manager);
    } finally {
      active.delete(runner.manager);
    }
    await runner.commitTransaction();
  } catch (error) {
    failed = true;
    failure = error;
    try {
      if (runner.isTransactionActive) await runner.rollbackTransaction();
    } catch {
      poisoned.add(source.dataSource);
    }
  }
  try {
    await runner.query("DISCARD ALL");
  } catch (error) {
    poisoned.add(source.dataSource);
    failed = true;
    failure = error;
  }
  try {
    await runner.release();
  } catch (error) {
    poisoned.add(source.dataSource);
    failed = true;
    failure = error;
  }
  if (poisoned.has(source.dataSource)) {
    try {
      await source.dataSource.destroy();
    } catch {
      /* fail closed */
    }
  }
  if (failed) throw failure;
  return result;
}

type ContextRow = {
  id: string;
  name: string;
  tenant_id: string;
  tenant_name: string;
  location_id: string;
  location_name: string;
  actor_id: string;
};

// Only these fixed security-definer functions are exposed to the context adapter.
export async function staffContextStatement(
  manager: EntityManager,
  operation: "tenants" | "locations" | "selection",
  parameters: string[],
): Promise<ContextRow[]> {
  if (!active.has(manager) || !manager.queryRunner?.isTransactionActive)
    throw new Error("An active staff transaction is required");
  const statements = {
    tenants: "SELECT id::text AS id,name FROM staff_context_tenants($1)",
    locations: "SELECT id::text AS id,name FROM staff_context_locations($1,$2)",
    selection:
      "SELECT tenant_id::text,tenant_name,location_id::text,location_name,actor_id::text FROM staff_context_selection($1,$2,$3)",
  } as const;
  return manager.query(statements[operation], parameters);
}

export async function staffStatement(
  manager: EntityManager,
  operation: "context" | "success" | "eventTime" | "audit",
  parameters: unknown[],
): Promise<void> {
  if (!active.has(manager) || !manager.queryRunner?.isTransactionActive)
    throw new Error("An active staff transaction is required");
  const statements = {
    context:
      "SELECT set_config('app.tenant_id','',true),set_config('app.actor_id',$1,true),set_config('app.request_id',$2,true),set_config('app.action',$3,true),set_config('app.event_time',$4,true),set_config('app.reason','',true)",
    success: "SELECT record_authentication_event($1,NULL,'auth.success',$2)",
    eventTime: "SELECT set_config('app.event_time',$1,true)",
    audit: "SELECT record_authentication_event($1,NULL,$2,$3)",
  } as const;
  await manager.query(statements[operation], parameters);
}

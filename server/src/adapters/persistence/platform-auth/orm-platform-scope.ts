import {
  ViewColumn,
  DataSource,
  ViewEntity,
  EntityManager,
  EntityTarget,
  ObjectLiteral,
  Repository,
} from "typeorm";
import { ScopedDataSource } from "../orm/runtime-sources";

// The restricted role can read this security view, not the underlying actor table.
@ViewEntity({ name: "platform_auth_actor", synchronize: false })
export class PlatformAuthActorEntity {
  @ViewColumn() id!: string;
  @ViewColumn() kind!: string;
  @ViewColumn({ name: "system_key" }) systemKey!: string | null;
  @ViewColumn({ name: "platform_admin_id" })
  platformAdminId!: string | null;
}

const poisoned = new WeakSet<DataSource>();
const inflight = new WeakMap<DataSource, number>();
const verified = new WeakMap<EntityManager, DataSource>();
export function getPlatformRepository<T extends ObjectLiteral>(
  manager: EntityManager,
  target: EntityTarget<T>,
): Repository<T> {
  assertPlatformManager(manager);
  return manager.getRepository(target);
}
const validId = /^[1-9][0-9]*$/;
function assertPlatformManager(manager: EntityManager): void {
  const source = verified.get(manager);
  if (
    !source ||
    poisoned.has(source) ||
    !manager.queryRunner?.isTransactionActive
  )
    throw new Error("Active platform transaction required");
}

export async function setPlatformEventTime(
  manager: EntityManager,
  time: Date,
): Promise<void> {
  assertPlatformManager(manager);
  if (!Number.isFinite(time.getTime())) throw new Error("Invalid server clock");
  await manager.query("SELECT set_config('app.event_time',$1,true)", [
    time.toISOString(),
  ]);
}

export async function setPlatformActor(
  manager: EntityManager,
  actor: string,
): Promise<void> {
  assertPlatformManager(manager);
  if (!validId.test(actor)) throw new Error("Invalid actor");
  await manager.query("SELECT set_config('app.actor_id',$1,true)", [actor]);
}

export async function recordPlatformAuthEvent(
  manager: EntityManager,
  actor: string,
  action: "auth.success" | "auth.failure",
  requestId: string,
): Promise<void> {
  assertPlatformManager(manager);
  if (
    !validId.test(actor) ||
    !uuid.test(requestId) ||
    !["auth.success", "auth.failure"].includes(action)
  )
    throw new Error("Invalid audit context");
  await setPlatformActor(manager, actor);
  await manager.query(
    "SELECT record_platform_authentication_event($1::bigint,$2::text,$3::uuid)",
    [actor, action, requestId],
  );
}

// TypeORM's conflict builder emits excluded-column assignment, not the
// conditional increments and saturation guard of this atomic fixed window.
export async function consumePlatformRateWindow(
  manager: EntityManager,
  fingerprint: string,
  now: Date,
  actor: string,
): Promise<boolean> {
  assertPlatformManager(manager);
  if (
    !/^[0-9a-f]{64}$/.test(fingerprint) ||
    !Number.isFinite(now.getTime()) ||
    !validId.test(actor)
  )
    throw new Error("Invalid limiter context");
  const rows: Array<{ attempts: number }> = await manager.query(
    `INSERT INTO platform_auth_rate_limit(source_secret_hash,window_started_at,attempts,created_at,created_by)
          VALUES($1,$2,1,$2,$3) ON CONFLICT(source_secret_hash) DO UPDATE SET
          attempts=CASE WHEN platform_auth_rate_limit.window_started_at <= $2::timestamptz - interval '1 minute' THEN 1 ELSE LEAST(platform_auth_rate_limit.attempts+1,31) END,
          window_started_at=CASE WHEN platform_auth_rate_limit.window_started_at <= $2::timestamptz - interval '1 minute' THEN $2 ELSE platform_auth_rate_limit.window_started_at END,
          updated_at=$2,updated_by=$3,version=platform_auth_rate_limit.version+1
          WHERE platform_auth_rate_limit.attempts < 31 OR platform_auth_rate_limit.window_started_at <= $2::timestamptz - interval '1 minute'
          RETURNING attempts`,
    [fingerprint, now.toISOString(), actor],
  );
  return rows.length === 1 && rows[0].attempts <= 30;
}

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function withPlatformScope<T>(
  source: ScopedDataSource<"platform">,
  expectedRole: string,
  requestId: string,
  action: string,
  clock: () => Date,
  work: (manager: EntityManager, system: string, time: Date) => Promise<T>,
): Promise<T> {
  if (
    source.role !== "platform" ||
    !/^[a-z][a-z0-9_]{0,62}$/.test(expectedRole) ||
    !uuid.test(requestId) ||
    !action.trim() ||
    poisoned.has(source.dataSource)
  )
    throw new Error("Invalid platform scope");
  const runner = source.dataSource.createQueryRunner();
  inflight.set(source.dataSource, (inflight.get(source.dataSource) ?? 0) + 1);
  let result!: T;
  let error: unknown;
  let failed = false;
  try {
    await runner.connect();
    if (poisoned.has(source.dataSource))
      throw new Error("Platform source unavailable");
    await runner.query("DISCARD ALL");
    await runner.startTransaction("READ COMMITTED");
    const [role] =
      await runner.query(`SELECT current_user AS name,r.rolsuper,r.rolbypassrls,r.rolcreaterole,r.rolcreatedb,r.rolinherit,
      EXISTS (SELECT 1 FROM pg_auth_members m WHERE m.member=r.oid OR m.roleid=r.oid) AS memberships,
      EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname=current_schema() AND pg_has_role(current_user,c.relowner,'USAGE')) AS owner,
      has_schema_privilege(current_user,current_schema(),'CREATE') AS schema_create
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
      role.owner ||
      role.schema_create
    )
      throw new Error("Invalid platform role");
    // Reject privileges beyond the platform role's fixed column manifest, even
    // if a grant was added after startup validation.
    const rules: Record<
      string,
      {
        select?: string[] | "*";
        insert?: string[] | "*";
        update?: string[] | "*";
        delete?: boolean;
      }
    > = {
      platform_auth_actor: { select: "*" },
      platform_admin: {
        select: "*",
        update: [
          "password_failures",
          "password_locked_until",
          "mfa_last_step",
          "mfa_failures",
          "mfa_locked_until",
          "updated_at",
          "updated_by",
          "version",
        ],
      },
      platform_session: {
        select: "*",
        insert: "*",
        update: [
          "access_token_hash",
          "refresh_token_hash",
          "access_expires_at",
          "revoked_at",
          "updated_at",
          "updated_by",
          "version",
        ],
      },
      platform_mfa_challenge: {
        select: "*",
        insert: "*",
        update: [
          "failed_attempts",
          "consumed_at",
          "updated_at",
          "updated_by",
          "version",
        ],
      },
      platform_auth_rate_limit: {
        select: "*",
        insert: "*",
        update: "*",
        delete: true,
      },
    };
    const grants: Array<{
      table_name: string;
      column_name: string;
      can_select: boolean;
      can_insert: boolean;
      can_update: boolean;
      can_delete: boolean;
      can_reference: boolean;
    }> = await runner.query(
      `SELECT c.relname AS table_name,a.attname AS column_name, has_column_privilege(current_user,c.oid,a.attnum,'SELECT') AS can_select, has_column_privilege(current_user,c.oid,a.attnum,'INSERT') AS can_insert, has_column_privilege(current_user,c.oid,a.attnum,'UPDATE') AS can_update, has_table_privilege(current_user,c.oid,'DELETE') AS can_delete, has_column_privilege(current_user,c.oid,a.attnum,'REFERENCES') AS can_reference FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace JOIN pg_attribute a ON a.attrelid=c.oid AND a.attnum>0 AND NOT a.attisdropped WHERE n.nspname=current_schema() AND c.relkind IN ('r','p','v','m')`,
    );
    for (const grant of grants) {
      const rule = rules[grant.table_name] ?? {};
      const allows = (columns: string[] | "*" | undefined) =>
        columns === "*" || (columns?.includes(grant.column_name) ?? false);
      if (
        grant.can_select !== allows(rule.select) ||
        grant.can_insert !== allows(rule.insert) ||
        grant.can_update !== allows(rule.update) ||
        grant.can_delete !== (rule.delete ?? false) ||
        grant.can_reference
      )
        throw new Error("Invalid platform privileges");
    }
    const [extra] = await runner.query(
      `SELECT
      EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname=current_schema() AND c.relkind IN ('r','p','v','m') AND has_table_privilege(current_user,c.oid,'TRUNCATE,REFERENCES,TRIGGER')) AS table_extra,
      EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname=current_schema() AND p.prosecdef AND p.prorettype <> 'pg_catalog.trigger'::regtype AND p.oid IS DISTINCT FROM to_regprocedure(format('%I.record_platform_authentication_event(bigint,text,uuid)',current_schema())) AND has_function_privilege(current_user,p.oid,'EXECUTE')) AS function_extra,
      EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname=current_schema() AND c.relkind='S' AND (has_sequence_privilege(current_user,c.oid,'SELECT,UPDATE') OR (has_sequence_privilege(current_user,c.oid,'USAGE') AND c.relname <> ALL($1::text[])))) AS sequence_extra,
      EXISTS (SELECT 1 FROM pg_namespace n WHERE n.nspname=current_schema() AND pg_has_role(current_user,n.nspowner,'USAGE')) AS schema_owner,
      EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid=to_regprocedure(format('%I.record_platform_authentication_event(bigint,text,uuid)',current_schema())) AND p.prosecdef AND has_function_privilege(current_user,p.oid,'EXECUTE')) AS audit_function`,
      [
        [
          "platform_session_id_seq",
          "platform_mfa_challenge_id_seq",
          "platform_auth_rate_limit_id_seq",
        ],
      ],
    );
    if (
      extra.table_extra ||
      extra.function_extra ||
      extra.sequence_extra ||
      extra.schema_owner ||
      !extra.audit_function
    )
      throw new Error("Invalid platform privileges");
    if (poisoned.has(source.dataSource))
      throw new Error("Platform source unavailable");
    verified.set(runner.manager, source.dataSource);
    try {
      const system = await getPlatformRepository(
        runner.manager,
        PlatformAuthActorEntity,
      ).findOneBy({ kind: "system", systemKey: "system" });
      if (!system || !validId.test(system.id))
        throw new Error("System actor unavailable");
      const time = clock();
      if (!Number.isFinite(time.getTime()))
        throw new Error("Invalid server clock");
      await runner.query(
        "SELECT set_config('app.actor_id',$1,true),set_config('app.request_id',$2,true),set_config('app.event_time',$3,true),set_config('app.action',$4,true),set_config('app.tenant_id','',true)",
        [system.id, requestId, time.toISOString(), action],
      );
      assertPlatformManager(runner.manager);
      result = await work(runner.manager, system.id, time);
      assertPlatformManager(runner.manager);
    } finally {
      verified.delete(runner.manager);
    }
    if (poisoned.has(source.dataSource))
      throw new Error("Platform source unavailable");
    await runner.commitTransaction();
  } catch (e) {
    failed = true;
    error = e;
    try {
      if (runner.isTransactionActive) await runner.rollbackTransaction();
    } catch {
      poisoned.add(source.dataSource);
    }
  }
  try {
    await runner.query("DISCARD ALL");
  } catch (e) {
    poisoned.add(source.dataSource);
    failed = true;
    error = e;
  }
  try {
    await runner.release();
  } catch (e) {
    poisoned.add(source.dataSource);
    failed = true;
    error = e;
  }
  const remaining = (inflight.get(source.dataSource) ?? 1) - 1;
  inflight.set(source.dataSource, remaining);
  if (poisoned.has(source.dataSource) && remaining === 0) {
    try {
      await source.dataSource.destroy();
    } catch {
      /* remains poisoned */
    }
  }
  if (failed) throw error;
  return result;
}

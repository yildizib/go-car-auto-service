import "reflect-metadata";
import { DataSource } from "typeorm";
import { runtimeEntities } from "./runtime-entities";

export type RuntimeRole =
  | "tenant"
  | "staff"
  | "platform"
  | "worker"
  | "support"
  | "supportLifecycle"
  | "directory";
export type ScopedDataSource<R extends RuntimeRole> = {
  readonly role: R;
  readonly dataSource: DataSource;
};
const verifiedSupportSources = new WeakMap<DataSource, string>();
const verifiedDirectorySources = new WeakMap<DataSource, string>();
const verifiedLifecycleSources = new WeakMap<DataSource, string>();

export function isVerifiedSupportLifecycleSource(
  source: ScopedDataSource<"supportLifecycle">,
  role: string,
): boolean {
  return (
    source.role === "supportLifecycle" &&
    source.dataSource.isInitialized &&
    verifiedLifecycleSources.get(source.dataSource) === role
  );
}

export function isVerifiedDirectorySource(
  source: ScopedDataSource<"directory">,
  expectedRole: string,
): boolean {
  return (
    source.role === "directory" &&
    source.dataSource.isInitialized &&
    verifiedDirectorySources.get(source.dataSource) === expectedRole
  );
}

export function isVerifiedSupportSource(
  source: ScopedDataSource<"support">,
  expectedRole: string,
): boolean {
  return (
    source.role === "support" &&
    source.dataSource.isInitialized &&
    verifiedSupportSources.get(source.dataSource) === expectedRole
  );
}

// Runtime connections are distinct from the owner migration source. The fixed
// PostgreSQL catalog query below rejects unsafe role capabilities at startup.
export type ApiRole = Exclude<
  RuntimeRole,
  "worker" | "support" | "directory" | "supportLifecycle"
>;
export async function createRuntimeSources(
  urls: Record<ApiRole, string>,
  expectedRoles: Record<ApiRole, string>,
  requireStaffContext = false,
): Promise<{ [R in ApiRole]: ScopedDataSource<R> }> {
  return createSources(
    ["tenant", "staff", "platform"],
    urls,
    expectedRoles,
    requireStaffContext,
  ) as Promise<{ [R in ApiRole]: ScopedDataSource<R> }>;
}
export async function createSupportSource(
  url: string,
  expectedRole: string,
): Promise<ScopedDataSource<"support">> {
  const sources = await createSources(
    ["support"],
    { support: url },
    { support: expectedRole },
  );
  verifiedSupportSources.set(sources.support!.dataSource, expectedRole);
  return sources.support as ScopedDataSource<"support">;
}
export async function createSupportLifecycleSource(
  url: string,
  expectedRole: string,
): Promise<ScopedDataSource<"supportLifecycle">> {
  const sources = await createSources(
    ["supportLifecycle"],
    { supportLifecycle: url },
    { supportLifecycle: expectedRole },
  );
  verifiedLifecycleSources.set(
    sources.supportLifecycle!.dataSource,
    expectedRole,
  );
  return sources.supportLifecycle as ScopedDataSource<"supportLifecycle">;
}
export async function createDirectorySource(
  url: string,
  expectedRole: string,
): Promise<ScopedDataSource<"directory">> {
  const sources = await createSources(
    ["directory"],
    { directory: url },
    { directory: expectedRole },
  );
  verifiedDirectorySources.set(sources.directory!.dataSource, expectedRole);
  return sources.directory as ScopedDataSource<"directory">;
}
export async function createWorkerSource(
  url: string,
  expectedRole: string,
): Promise<ScopedDataSource<"worker">> {
  const sources = await createSources(
    ["worker"],
    { worker: url },
    { worker: expectedRole },
  );
  return sources.worker as ScopedDataSource<"worker">;
}
async function createSources(
  roles: RuntimeRole[],
  urls: Partial<Record<RuntimeRole, string>>,
  expectedRoles: Partial<Record<RuntimeRole, string>>,
  requireStaffContext = false,
): Promise<Partial<Record<RuntimeRole, ScopedDataSource<RuntimeRole>>>> {
  const names: string[] = [];
  const secrets: string[] = [];
  for (const role of roles) {
    const url = new URL(urls[role]!);
    const name = decodeURIComponent(url.username);
    const secret = decodeURIComponent(url.password);
    if (
      !["postgres:", "postgresql:"].includes(url.protocol) ||
      !name ||
      !secret ||
      name !== expectedRoles[role]
    )
      throw new Error("Invalid runtime database role configuration");
    names.push(name);
    secrets.push(secret);
  }
  if (
    new Set(names).size !== roles.length ||
    new Set(secrets).size !== roles.length
  )
    throw new Error("Runtime database roles and credentials must be distinct");
  const create = <R extends RuntimeRole>(role: R): ScopedDataSource<R> => ({
    role,
    dataSource: new DataSource({
      type: "postgres",
      url: urls[role]!,
      entities: [...runtimeEntities[role]],
      synchronize: false,
      migrationsRun: false,
      migrations: [],
    }),
  });
  const sources: Partial<Record<RuntimeRole, ScopedDataSource<RuntimeRole>>> =
    {};
  for (const role of roles) sources[role] = create(role);
  try {
    for (const source of Object.values(sources)) {
      await source.dataSource.initialize();
      const [role] = await source.dataSource
        .query(`SELECT current_user AS name,r.rolsuper,r.rolbypassrls,r.rolcreaterole,r.rolcreatedb,r.rolinherit,
        EXISTS (SELECT 1 FROM pg_auth_members m WHERE m.member=r.oid OR m.roleid=r.oid) AS has_memberships,
        EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
          WHERE n.nspname=current_schema() AND pg_has_role(current_user,c.relowner,'USAGE')) AS owns_tables,
        EXISTS (SELECT 1 FROM pg_namespace n WHERE n.nspname=current_schema()
          AND pg_has_role(current_user,n.nspowner,'USAGE')) AS owns_schema,
        has_schema_privilege(current_user,current_schema(),'CREATE') AS schema_create
        FROM pg_roles r WHERE r.rolname=current_user`);
      if (
        !role ||
        role.name !== expectedRoles[source.role] ||
        role.rolsuper ||
        role.rolbypassrls ||
        role.rolcreaterole ||
        role.rolcreatedb ||
        role.rolinherit ||
        role.has_memberships ||
        role.schema_create ||
        role.owns_tables ||
        role.owns_schema
      )
        throw new Error("Unsafe runtime database role");
      const permittedTables: Record<RuntimeRole, string[]> = {
        tenant: [
          "location",
          "tenant_membership",
          "membership_location",
          "tenant_role",
          "membership_role",
          "role_permission",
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
        ],
        staff: ["app_user", "actor", "auth_session"],
        platform: [
          "platform_auth_actor",
          "platform_admin",
          "platform_session",
          "platform_mfa_challenge",
          "platform_auth_rate_limit",
        ],
        worker: [],
        support: [],
        supportLifecycle: [],
        directory: [],
      };
      const permittedFunctions: Record<RuntimeRole, string[]> = {
        tenant: [
          "tenant_context_member",
          "tenant_context_location",
          "tenant_has_permission",
          "tenant_assert_staff_session",
          "tenant_staff_read_allowed",
          "tenant_create_user",
          "tenant_reset_user_password",
          "tenant_settings_read",
          "tenant_settings_update",
        ],
        staff: [
          "staff_has_active_membership",
          "record_authentication_event",
          "staff_context_tenants",
          "staff_context_locations",
          "staff_context_selection",
        ],
        platform: ["record_platform_authentication_event"],
        worker: ["media_key_is_referenced"],
        support: ["support_tenant_summary"],
        supportLifecycle: ["support_session_lifecycle"],
        directory: ["platform_tenant_directory", "platform_tenant_create"],
      };
      const [grants] = await source.dataSource.query(
        `SELECT
        EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
          WHERE n.nspname=current_schema() AND c.relkind IN ('r','p','v','m')
            AND NOT (c.relname=ANY($1::text[]))
            AND (has_table_privilege(current_user,c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
              OR has_any_column_privilege(current_user,c.oid,'SELECT,INSERT,UPDATE,REFERENCES'))) AS table_access,
        EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
          WHERE n.nspname=current_schema() AND p.prosecdef AND p.prorettype <> 'pg_catalog.trigger'::regtype AND NOT (p.proname=ANY($2::text[]))
            AND has_function_privilege(current_user,p.oid,'EXECUTE')) AS function_access,
        CASE WHEN $3::boolean THEN has_table_privilege(current_user, current_schema() || '.audit_event', 'INSERT,UPDATE,DELETE,TRUNCATE') ELSE false END AS audit_write,
        EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
          WHERE n.nspname=current_schema() AND c.relkind IN ('r','p','v','m') AND (
            has_table_privilege(current_user,c.oid,'TRUNCATE,REFERENCES,TRIGGER')
            OR ($4='staff' AND c.relname IN ('actor','app_user','auth_session') AND has_table_privilege(current_user,c.oid,'DELETE'))
            OR ($4='staff' AND c.relname IN ('actor','app_user') AND has_table_privilege(current_user,c.oid,'INSERT'))
            OR ($4='staff' AND c.relname='actor' AND has_any_column_privilege(current_user,c.oid,'UPDATE'))
            OR ($4='platform' AND c.relname IN ('platform_admin','platform_session','platform_mfa_challenge') AND has_table_privilege(current_user,c.oid,'DELETE'))
            OR ($4='platform' AND c.relname='platform_admin' AND has_table_privilege(current_user,c.oid,'INSERT'))
          )) AS extra_write`,
        [
          permittedTables[source.role],
          permittedFunctions[source.role],
          source.role === "tenant",
          source.role,
        ],
      );
      if (source.role === "support") {
        const [capability] = await source.dataSource.query(
          `SELECT has_function_privilege(current_user, to_regprocedure(current_schema() || '.support_tenant_summary(text,bigint,uuid,timestamptz)'), 'EXECUTE') AS allowed,
          EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
            WHERE n.nspname=current_schema() AND p.proname='support_tenant_summary'
            AND p.oid <> to_regprocedure(current_schema() || '.support_tenant_summary(text,bigint,uuid,timestamptz)')
            AND has_function_privilege(current_user,p.oid,'EXECUTE')) AS extra_overload`,
        );
        if (!capability?.allowed || capability.extra_overload)
          throw new Error("Support capability unavailable");
      }
      if (source.role === "supportLifecycle") {
        const [capability] = await source.dataSource.query(
          `SELECT has_function_privilege(current_user, to_regprocedure(current_schema() || '.support_session_lifecycle(text,text,bigint,bigint,text,integer,integer,integer,uuid,timestamptz)'), 'EXECUTE') AS allowed,
          EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
            WHERE n.nspname=current_schema() AND p.proname='support_session_lifecycle'
            AND p.oid <> to_regprocedure(current_schema() || '.support_session_lifecycle(text,text,bigint,bigint,text,integer,integer,integer,uuid,timestamptz)')
            AND has_function_privilege(current_user,p.oid,'EXECUTE')) AS extra_overload`,
        );
        if (!capability?.allowed || capability.extra_overload)
          throw new Error("Support lifecycle capability unavailable");
      }
      if (source.role === "directory") {
        const [capability] = await source.dataSource.query(
          `SELECT has_function_privilege(current_user, to_regprocedure(current_schema() || '.platform_tenant_directory(text,bigint,integer,integer)'), 'EXECUTE') AS allowed,
          EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
            WHERE n.nspname=current_schema() AND p.proname='platform_tenant_directory'
            AND p.oid <> to_regprocedure(current_schema() || '.platform_tenant_directory(text,bigint,integer,integer)')
            AND has_function_privilege(current_user,p.oid,'EXECUTE')) AS extra_overload`,
        );
        const [create] = await source.dataSource.query(
          `SELECT has_function_privilege(current_user, to_regprocedure(current_schema() || '.platform_tenant_create(text,uuid,timestamptz,text,text,text,text,text,text)'), 'EXECUTE') AS allowed,
          EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
            WHERE n.nspname=current_schema() AND p.proname='platform_tenant_create'
            AND p.oid <> to_regprocedure(current_schema() || '.platform_tenant_create(text,uuid,timestamptz,text,text,text,text,text,text)')
            AND has_function_privilege(current_user,p.oid,'EXECUTE')) AS extra_overload`,
        );
        if (
          !capability?.allowed ||
          capability.extra_overload ||
          !create?.allowed ||
          create.extra_overload
        )
          throw new Error("Platform directory capability unavailable");
      }
      if (source.role === "staff" || source.role === "tenant") {
        const signatures =
          source.role === "staff"
            ? [
                "staff_context_tenants(text)",
                "staff_context_locations(text,bigint)",
                "staff_context_selection(text,bigint,bigint)",
              ]
            : [
                "tenant_assert_staff_session(text)",
                "tenant_staff_read_allowed(text,bigint)",
                "tenant_create_user(text,text,timestamptz,text)",
                "tenant_reset_user_password(bigint,text,timestamptz)",
                "tenant_settings_read()",
                "tenant_settings_update(bigint,text,text)",
              ];
        const [capability] = await source.dataSource.query(
          `SELECT
            EXISTS (SELECT 1 FROM unnest($1::text[]) AS s(signature)
              WHERE to_regprocedure(current_schema() || '.' || s.signature) IS NULL
                OR NOT has_function_privilege(current_user, to_regprocedure(current_schema() || '.' || s.signature), 'EXECUTE')) AS missing,
            EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
              WHERE n.nspname=current_schema()
                AND p.proname = ANY($2::text[])
                AND NOT EXISTS (SELECT 1 FROM unnest($1::text[]) AS s(signature)
                  WHERE p.oid = to_regprocedure(current_schema() || '.' || s.signature)::oid)
                AND has_function_privilege(current_user,p.oid,'EXECUTE')) AS extra`,
          [signatures, signatures.map((signature) => signature.split("(")[0])],
        );
        if (capability.extra || (requireStaffContext && capability.missing))
          throw new Error("Staff context capability unavailable");
      }
      // Migration-sensitive manifest: these capabilities mirror the four role
      // provisioners. Extend both together when a migration adds privileges.
      type ColumnRule = "*" | readonly string[];
      type TableRule = {
        select?: ColumnRule;
        insert?: ColumnRule;
        update?: ColumnRule;
        delete?: boolean;
      };
      const staffUserSelect = [
        "id",
        "login_name",
        "password_hash",
        "status",
        "must_change_password",
        "temp_password_expires_at",
        "version",
      ];
      const staffUserUpdate = [
        "password_hash",
        "must_change_password",
        "temp_password_expires_at",
        "updated_at",
        "updated_by",
        "version",
      ];
      const tenantRules: Record<string, TableRule> = {};
      for (const name of permittedTables.tenant)
        tenantRules[name] =
          name === "audit_event"
            ? { select: "*" }
            : { select: "*", insert: "*", update: "*", delete: true };
      const rules: Record<RuntimeRole, Record<string, TableRule>> = {
        tenant: tenantRules,
        staff: {
          actor: { select: ["id", "kind", "app_user_id", "system_key"] },
          app_user: { select: staffUserSelect, update: staffUserUpdate },
          auth_session: { select: "*", insert: "*", update: "*" },
        },
        platform: {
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
        },
        worker: {},
        support: {},
        supportLifecycle: {},
        directory: {},
      };
      const rows: Array<{
        table_name: string;
        column_name: string;
        can_select: boolean;
        can_insert: boolean;
        can_update: boolean;
        can_delete: boolean;
      }> = await source.dataSource
        .query(`SELECT c.relname AS table_name,a.attname AS column_name,
        has_column_privilege(current_user,c.oid,a.attnum,'SELECT') AS can_select,
        has_column_privilege(current_user,c.oid,a.attnum,'INSERT') AS can_insert,
        has_column_privilege(current_user,c.oid,a.attnum,'UPDATE') AS can_update,
        has_table_privilege(current_user,c.oid,'DELETE') AS can_delete
        FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
        JOIN pg_attribute a ON a.attrelid=c.oid AND a.attnum>0 AND NOT a.attisdropped
        WHERE n.nspname=current_schema() AND c.relkind IN ('r','p','v','m')`);
      for (const row of rows) {
        const rule = rules[source.role][row.table_name] ?? {};
        const allowed = (value: ColumnRule | undefined) =>
          value === "*" || (value?.includes(row.column_name) ?? false);
        if (
          row.can_select !== allowed(rule.select) ||
          row.can_insert !== allowed(rule.insert) ||
          row.can_update !== allowed(rule.update) ||
          row.can_delete !== (rule.delete ?? false)
        )
          throw new Error("Unsafe runtime database column privileges");
      }
      const allowedSequences: Record<RuntimeRole, string[]> = {
        tenant: permittedTables.tenant
          .filter((name) => name !== "audit_event")
          .map((name) => `${name}_id_seq`),
        staff: ["auth_session_id_seq"],
        platform: [
          "platform_session_id_seq",
          "platform_mfa_challenge_id_seq",
          "platform_auth_rate_limit_id_seq",
        ],
        worker: [],
        support: [],
        supportLifecycle: [],
        directory: [],
      };
      const sequences: Array<{
        name: string;
        usage: boolean;
        select: boolean;
        update: boolean;
      }> = await source.dataSource.query(`SELECT c.relname AS name,
        has_sequence_privilege(current_user,c.oid,'USAGE') AS usage,
        has_sequence_privilege(current_user,c.oid,'SELECT') AS select,
        has_sequence_privilege(current_user,c.oid,'UPDATE') AS update
        FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname=current_schema() AND c.relkind='S'`);
      for (const sequence of sequences) {
        if (
          sequence.usage !==
            allowedSequences[source.role].includes(sequence.name) ||
          sequence.select ||
          sequence.update
        )
          throw new Error("Unsafe runtime database sequence privileges");
      }
      if (
        grants.table_access ||
        grants.function_access ||
        grants.audit_write ||
        grants.extra_write
      )
        throw new Error("Unsafe runtime database privileges");
    }
    return sources;
  } catch (error) {
    await Promise.all(
      Object.values(sources).map(async ({ dataSource }) => {
        if (dataSource.isInitialized) await dataSource.destroy();
      }),
    );
    throw error;
  }
}

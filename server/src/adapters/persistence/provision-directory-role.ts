import { Client } from "pg";

/** Offline owner-only provisioning; the role has no direct table privileges. */
export async function provisionDirectoryRole(
  ownerUrl: string,
  roleName: string,
  password: string,
  otherRoles: readonly string[],
  otherPasswords: readonly string[],
): Promise<void> {
  const owner = new URL(ownerUrl);
  if (
    !/^[a-z][a-z0-9_]{0,62}$/.test(roleName) ||
    !/^[A-Za-z0-9]{16,}$/.test(password) ||
    otherRoles.length < 5 ||
    otherPasswords.length !== otherRoles.length ||
    otherRoles.some((x) => !x) ||
    otherPasswords.some((x) => !x) ||
    new Set(otherRoles).size !== otherRoles.length ||
    new Set(otherPasswords).size !== otherPasswords.length ||
    otherRoles.includes(decodeURIComponent(owner.username)) ||
    otherPasswords.includes(decodeURIComponent(owner.password)) ||
    otherRoles.includes(roleName) ||
    otherPasswords.includes(password) ||
    decodeURIComponent(owner.username) === roleName ||
    decodeURIComponent(owner.password) === password
  )
    throw new Error("Invalid directory role configuration");
  const db = new Client({ connectionString: ownerUrl });
  await db.connect();
  try {
    await db.query("BEGIN");
    const schemaName = (await db.query("SELECT current_schema() AS name"))
      .rows[0].name as string;
    const schema = `"${schemaName.replace(/"/g, '""')}"`;
    const role = `"${roleName}"`;
    const found = await db.query(
      "SELECT shobj_description(oid,'pg_authid') AS marker FROM pg_roles WHERE rolname=$1",
      [roleName],
    );
    if (found.rowCount) {
      if (found.rows[0].marker !== "Go Electric platform tenant directory role")
        throw new Error("Existing role is not managed by directory");
      const [unsafe] = (
        await db.query(
          `SELECT EXISTS (SELECT 1 FROM pg_auth_members m JOIN pg_roles r ON r.oid=m.member OR r.oid=m.roleid WHERE r.rolname=$1)
          OR EXISTS (SELECT 1 FROM pg_class c JOIN pg_roles r ON r.oid=c.relowner WHERE r.rolname=$1)
          OR EXISTS (SELECT 1 FROM pg_namespace n JOIN pg_roles r ON r.oid=n.nspowner WHERE r.rolname=$1) AS unsafe`,
          [roleName],
        )
      ).rows;
      if (unsafe.unsafe) throw new Error("Unsafe existing directory role");
    }
    const [command] = (
      await db.query("SELECT format($1::text,$2::text,$3::text) AS sql", [
        found.rowCount
          ? "ALTER ROLE %I LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS PASSWORD %L"
          : "CREATE ROLE %I LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS PASSWORD %L",
        roleName,
        password,
      ])
    ).rows;
    await db.query(command.sql as string);
    await db.query(
      `COMMENT ON ROLE ${role} IS 'Go Electric platform tenant directory role'`,
    );
    await db.query(`REVOKE ALL PRIVILEGES ON SCHEMA ${schema} FROM ${role}`);
    await db.query(
      `REVOKE ALL PRIVILEGES ON ALL TABLES IN SCHEMA ${schema} FROM ${role}`,
    );
    await db.query(
      `REVOKE ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA ${schema} FROM ${role}`,
    );
    await db.query(
      `REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA ${schema} FROM ${role}`,
    );
    const capability = await db.query(
      "SELECT to_regprocedure($1) IS NOT NULL AS present",
      [`${schema}.platform_tenant_directory(text,bigint,integer,integer)`],
    );
    if (!capability.rows[0].present)
      throw new Error("Directory capability unavailable");
    const create = await db.query(
      "SELECT to_regprocedure($1) IS NOT NULL AS present",
      [
        `${schema}.platform_tenant_create(text,uuid,timestamptz,text,text,text,text,text,text)`,
      ],
    );
    if (!create.rows[0].present)
      throw new Error("Provisioning capability unavailable");
    await db.query(`GRANT USAGE ON SCHEMA ${schema} TO ${role}`);
    await db.query(
      `GRANT EXECUTE ON FUNCTION ${schema}.platform_tenant_directory(text,bigint,integer,integer) TO ${role}`,
    );
    await db.query(
      `GRANT EXECUTE ON FUNCTION ${schema}.platform_tenant_create(text,uuid,timestamptz,text,text,text,text,text,text) TO ${role}`,
    );
    await db.query("COMMIT");
  } catch (error) {
    await db.query("ROLLBACK");
    throw error;
  } finally {
    await db.end();
  }
}

if (require.main === module) {
  const env = process.env;
  const roleNames = [
    "TENANT_DB_ROLE",
    "STAFF_AUTH_DB_ROLE",
    "PLATFORM_AUTH_ROLE",
    "SUPPORT_DB_ROLE",
    "MEDIA_WORKER_DB_ROLE",
  ];
  const passwordNames = [
    "TENANT_DB_PASSWORD",
    "STAFF_AUTH_DB_PASSWORD",
    "PLATFORM_AUTH_PASSWORD",
    "SUPPORT_DB_PASSWORD",
    "MEDIA_WORKER_DB_PASSWORD",
  ];
  const roles = roleNames.map((name) => env[name] ?? "");
  const passwords = passwordNames.map((name) => env[name] ?? "");
  if (
    !env.DATABASE_URL ||
    !env.DIRECTORY_DB_ROLE ||
    !env.DIRECTORY_DB_PASSWORD
  ) {
    console.error("Directory role configuration missing");
    process.exitCode = 1;
  } else {
    provisionDirectoryRole(
      env.DATABASE_URL,
      env.DIRECTORY_DB_ROLE,
      env.DIRECTORY_DB_PASSWORD,
      roles,
      passwords,
    ).catch(() => {
      console.error("Directory role provisioning failed");
      process.exitCode = 1;
    });
  }
}

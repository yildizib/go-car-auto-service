import { Client } from "pg";

/** Owner-only, offline role setup. This role has no direct table privileges. */
export async function provisionSupportLifecycleRole(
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
    otherRoles.length < 6 ||
    otherPasswords.length !== otherRoles.length ||
    otherRoles.some((x) => !x) ||
    otherPasswords.some((x) => !x) ||
    new Set(otherRoles).size !== otherRoles.length ||
    new Set(otherPasswords).size !== otherPasswords.length ||
    otherRoles.includes(decodeURIComponent(owner.username)) ||
    otherPasswords.includes(decodeURIComponent(owner.password)) ||
    ["user", "username", "password"].some((key) =>
      owner.searchParams.has(key),
    ) ||
    otherRoles.includes(roleName) ||
    otherPasswords.includes(password) ||
    decodeURIComponent(owner.username) === roleName ||
    decodeURIComponent(owner.password) === password
  )
    throw new Error("Invalid support lifecycle role configuration");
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
      if (found.rows[0].marker !== "Go Electric support lifecycle role")
        throw new Error("Existing role is not managed by support lifecycle");
      const { unsafe } = (
        await db.query(
          `SELECT EXISTS (SELECT 1 FROM pg_auth_members m JOIN pg_roles r ON r.oid=m.member OR r.oid=m.roleid WHERE r.rolname=$1)
         OR EXISTS (SELECT 1 FROM pg_class c JOIN pg_roles r ON r.oid=c.relowner WHERE r.rolname=$1)
         OR EXISTS (SELECT 1 FROM pg_namespace n JOIN pg_roles r ON r.oid=n.nspowner WHERE r.rolname=$1) AS unsafe`,
          [roleName],
        )
      ).rows[0];
      if (unsafe) throw new Error("Unsafe existing lifecycle role");
    }
    const command = (
      await db.query("SELECT format($1::text,$2::text,$3::text) AS sql", [
        found.rowCount
          ? "ALTER ROLE %I LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS PASSWORD %L"
          : "CREATE ROLE %I LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS PASSWORD %L",
        roleName,
        password,
      ])
    ).rows[0].sql as string;
    await db.query(command);
    await db.query(
      `COMMENT ON ROLE ${role} IS 'Go Electric support lifecycle role'`,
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
    const signature = `${schema}.support_session_lifecycle(text,text,bigint,bigint,text,integer,integer,integer,uuid,timestamptz)`;
    if (
      !(
        await db.query("SELECT to_regprocedure($1) IS NOT NULL AS present", [
          signature,
        ])
      ).rows[0].present
    )
      throw new Error("Support lifecycle capability unavailable");
    await db.query(`GRANT USAGE ON SCHEMA ${schema} TO ${role}`);
    await db.query(`GRANT EXECUTE ON FUNCTION ${signature} TO ${role}`);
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
  const roles = [
    "TENANT_DB_ROLE",
    "STAFF_AUTH_DB_ROLE",
    "PLATFORM_AUTH_ROLE",
    "SUPPORT_DB_ROLE",
    "DIRECTORY_DB_ROLE",
    "MEDIA_WORKER_DB_ROLE",
  ].map((key) => env[key] ?? "");
  const passwords = [
    "TENANT_DB_PASSWORD",
    "STAFF_AUTH_DB_PASSWORD",
    "PLATFORM_AUTH_PASSWORD",
    "SUPPORT_DB_PASSWORD",
    "DIRECTORY_DB_PASSWORD",
    "MEDIA_WORKER_DB_PASSWORD",
  ].map((key) => env[key] ?? "");
  if (
    !env.DATABASE_URL ||
    !env.SUPPORT_LIFECYCLE_DB_ROLE ||
    !env.SUPPORT_LIFECYCLE_DB_PASSWORD
  ) {
    console.error("Support lifecycle role configuration missing");
    process.exitCode = 1;
  } else {
    provisionSupportLifecycleRole(
      env.DATABASE_URL,
      env.SUPPORT_LIFECYCLE_DB_ROLE,
      env.SUPPORT_LIFECYCLE_DB_PASSWORD,
      roles,
      passwords,
    ).catch(() => {
      console.error("Support lifecycle role provisioning failed");
      process.exitCode = 1;
    });
  }
}

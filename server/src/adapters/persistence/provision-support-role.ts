import { Client } from "pg";

/** Provision only after migration, using an owner connection and distinct secrets. */
export async function provisionSupportRole(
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
    otherRoles.length < 4 ||
    otherPasswords.length !== otherRoles.length ||
    otherRoles.some((x) => !x) ||
    otherPasswords.some((x) => !x) ||
    otherRoles.includes(roleName) ||
    otherPasswords.includes(password) ||
    decodeURIComponent(owner.username) === roleName ||
    decodeURIComponent(owner.password) === password
  )
    throw new Error("Invalid support role configuration");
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
      if (found.rows[0].marker !== "Go Electric support read role")
        throw new Error("Existing role is not managed by support");
      const unsafe = await db.query(
        `SELECT EXISTS (SELECT 1 FROM pg_auth_members m JOIN pg_roles r ON r.oid=m.member OR r.oid=m.roleid WHERE r.rolname=$1)
        OR EXISTS (SELECT 1 FROM pg_class c JOIN pg_roles r ON r.oid=c.relowner WHERE r.rolname=$1)
        OR EXISTS (SELECT 1 FROM pg_namespace n JOIN pg_roles r ON r.oid=n.nspowner WHERE r.rolname=$1) AS unsafe`,
        [roleName],
      );
      if (unsafe.rows[0].unsafe)
        throw new Error("Unsafe existing support role");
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
      `COMMENT ON ROLE ${role} IS 'Go Electric support read role'`,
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
      [`${schema}.support_tenant_summary(text,bigint,uuid,timestamptz)`],
    );
    if (!capability.rows[0].present)
      throw new Error("Support capability unavailable");
    await db.query(`GRANT USAGE ON SCHEMA ${schema} TO ${role}`);
    await db.query(
      `GRANT EXECUTE ON FUNCTION ${schema}.support_tenant_summary(text,bigint,uuid,timestamptz) TO ${role}`,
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
  const {
    DATABASE_URL,
    SUPPORT_DB_ROLE,
    SUPPORT_DB_PASSWORD,
    TENANT_DB_ROLE,
    TENANT_DB_PASSWORD,
    STAFF_AUTH_DB_ROLE,
    STAFF_AUTH_DB_PASSWORD,
    PLATFORM_AUTH_ROLE,
    PLATFORM_AUTH_PASSWORD,
    MEDIA_WORKER_DB_ROLE,
    MEDIA_WORKER_DB_PASSWORD,
  } = process.env;
  if (
    !DATABASE_URL ||
    !SUPPORT_DB_ROLE ||
    !SUPPORT_DB_PASSWORD ||
    !TENANT_DB_ROLE ||
    !TENANT_DB_PASSWORD ||
    !STAFF_AUTH_DB_ROLE ||
    !STAFF_AUTH_DB_PASSWORD ||
    !PLATFORM_AUTH_ROLE ||
    !PLATFORM_AUTH_PASSWORD ||
    !MEDIA_WORKER_DB_ROLE ||
    !MEDIA_WORKER_DB_PASSWORD
  ) {
    console.error("Support role configuration missing");
    process.exitCode = 1;
  } else
    provisionSupportRole(
      DATABASE_URL,
      SUPPORT_DB_ROLE,
      SUPPORT_DB_PASSWORD,
      [
        TENANT_DB_ROLE,
        STAFF_AUTH_DB_ROLE,
        PLATFORM_AUTH_ROLE,
        MEDIA_WORKER_DB_ROLE,
      ],
      [
        TENANT_DB_PASSWORD,
        STAFF_AUTH_DB_PASSWORD,
        PLATFORM_AUTH_PASSWORD,
        MEDIA_WORKER_DB_PASSWORD,
      ],
    ).catch(() => {
      console.error("Support role provisioning failed");
      process.exitCode = 1;
    });
}

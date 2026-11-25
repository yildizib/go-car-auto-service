import { Client } from "pg";
import { readConfig } from "../../../config";

// Run after migrations, using the schema owner connection and a dedicated worker secret.
async function provision(): Promise<void> {
  const roleName =
    process.env.MEDIA_WORKER_DB_ROLE ?? "go_electric_media_worker";
  const password = process.env.MEDIA_WORKER_DB_PASSWORD;
  const tenantPassword = process.env.TENANT_DB_PASSWORD;
  const staffPassword = process.env.STAFF_AUTH_DB_PASSWORD;
  const platformPassword = process.env.PLATFORM_AUTH_DB_PASSWORD;
  const ownerUrl = readConfig(process.env).databaseUrl;
  if (
    !/^[a-z][a-z0-9_]{0,62}$/.test(roleName) ||
    !password ||
    !/^[A-Za-z0-9]{16,}$/.test(password) ||
    !tenantPassword ||
    !staffPassword ||
    !platformPassword ||
    password === tenantPassword ||
    password === staffPassword ||
    password === platformPassword ||
    password === decodeURIComponent(new URL(ownerUrl).password) ||
    [
      process.env.TENANT_DB_ROLE ?? "go_electric_tenant",
      process.env.STAFF_AUTH_DB_ROLE ?? "go_electric_staff_auth",
      process.env.PLATFORM_AUTH_ROLE ?? "go_electric_platform_auth",
    ].includes(roleName)
  )
    throw new Error("Invalid media worker role configuration");
  const db = new Client({ connectionString: ownerUrl });
  await db.connect();
  try {
    await db.query("BEGIN");
    const schemaName = (await db.query("SELECT current_schema() AS name"))
      .rows[0].name as string;
    const schema = `"${schemaName.replace(/"/g, '""')}"`;
    const role = `"${roleName}"`;
    const found = await db.query(
      "SELECT shobj_description(oid, 'pg_authid') AS marker FROM pg_roles WHERE rolname=$1",
      [roleName],
    );
    if (found.rowCount) {
      if (found.rows[0].marker !== "Go Electric media reconciliation worker")
        throw new Error("Existing role is not managed by media reconciliation");
      const unsafe = await db.query(
        `SELECT EXISTS (SELECT 1 FROM pg_auth_members m JOIN pg_roles r
          ON r.oid=m.member OR r.oid=m.roleid WHERE r.rolname=$1)
          OR EXISTS (SELECT 1 FROM pg_class c JOIN pg_roles r ON r.oid=c.relowner WHERE r.rolname=$1)
          OR EXISTS (SELECT 1 FROM pg_namespace n JOIN pg_roles r ON r.oid=n.nspowner WHERE r.rolname=$1) AS unsafe`,
        [roleName],
      );
      if (unsafe.rows[0].unsafe)
        throw new Error(
          "Existing media worker role has memberships or owns objects",
        );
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
      `COMMENT ON ROLE ${role} IS 'Go Electric media reconciliation worker'`,
    );
    await db.query(`REVOKE ALL PRIVILEGES ON SCHEMA ${schema} FROM ${role}`);
    await db.query(
      `REVOKE ALL PRIVILEGES ON ALL TABLES IN SCHEMA ${schema} FROM ${role}`,
    );
    await db.query(
      `REVOKE ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA ${schema} FROM ${role}`,
    );
    await db.query(`GRANT USAGE ON SCHEMA ${schema} TO ${role}`);
    await db.query(
      `GRANT EXECUTE ON FUNCTION ${schema}.media_key_is_referenced(text) TO ${role}`,
    );
    const privileges = await db.query(
      `SELECT has_schema_privilege($1,$2,'CREATE') AS schema_create,
        EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
          WHERE n.nspname=$2 AND c.relkind IN ('r','p','v','m')
          AND has_table_privilege($1,c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE')) AS table_access`,
      [roleName, schemaName],
    );
    if (privileges.rows[0].schema_create || privileges.rows[0].table_access)
      throw new Error("Media worker role has excessive privileges");
    await db.query("COMMIT");
  } catch (error) {
    await db.query("ROLLBACK");
    throw error;
  } finally {
    await db.end();
  }
}

provision().catch(() => {
  console.error("Media worker role provisioning failed");
  process.exitCode = 1;
});

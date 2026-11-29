import { Client } from "pg";
import { readConfig } from "../../../config";

// Invoke only from the separately controlled migration/administration path.
async function provision(): Promise<void> {
  const roleName = process.env.STAFF_AUTH_DB_ROLE ?? "go_electric_staff_auth";
  const tenantRole = process.env.TENANT_DB_ROLE ?? "go_electric_tenant";
  const password = process.env.STAFF_AUTH_DB_PASSWORD;
  const tenantPassword = process.env.TENANT_DB_PASSWORD;
  const url = readConfig(process.env).databaseUrl;
  if (
    !/^[a-z][a-z0-9_]{0,62}$/.test(roleName) ||
    roleName === tenantRole ||
    !password ||
    !/^[A-Za-z0-9]{16,}$/.test(password) ||
    !tenantPassword ||
    password === tenantPassword ||
    password === decodeURIComponent(new URL(url).password)
  )
    throw new Error("Invalid staff role configuration");
  const db = new Client({ connectionString: url });
  await db.connect();
  try {
    await db.query("BEGIN");
    const schema =
      '"' +
      (await db.query("SELECT current_schema() AS name")).rows[0].name.replace(
        /"/g,
        '""',
      ) +
      '"';
    const role = `"${roleName}"`;
    const found = await db.query(
      "SELECT shobj_description(oid, 'pg_authid') AS marker FROM pg_roles WHERE rolname=$1",
      [roleName],
    );
    if (found.rowCount) {
      if (found.rows[0].marker !== "Go Electric staff authentication role")
        throw new Error("Existing role is not managed by staff authentication");
      const unsafe = await db.query(
        `SELECT EXISTS (SELECT 1 FROM pg_auth_members m JOIN pg_roles r ON (r.oid=m.member OR r.oid=m.roleid) WHERE r.rolname=$1) OR
        EXISTS (SELECT 1 FROM pg_class c JOIN pg_roles r ON r.oid=c.relowner WHERE r.rolname=$1) OR
        EXISTS (SELECT 1 FROM pg_namespace n JOIN pg_roles r ON r.oid=n.nspowner WHERE r.rolname=$1) AS unsafe`,
        [roleName],
      );
      if (unsafe.rows[0].unsafe) throw new Error("Unsafe existing staff role");
    }
    const statement = (
      await db.query("SELECT format($1::text,$2::text,$3::text) AS sql", [
        found.rowCount
          ? "ALTER ROLE %I LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS PASSWORD %L"
          : "CREATE ROLE %I LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS PASSWORD %L",
        roleName,
        password,
      ])
    ).rows[0].sql as string;
    await db.query(statement);
    await db.query(
      `COMMENT ON ROLE ${role} IS 'Go Electric staff authentication role'`,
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
      `GRANT SELECT (id,login_name,password_hash,status,must_change_password,temp_password_expires_at,version) ON ${schema}.app_user TO ${role}`,
    );
    await db.query(
      `GRANT UPDATE (password_hash,must_change_password,temp_password_expires_at,updated_at,updated_by,version) ON ${schema}.app_user TO ${role}`,
    );
    await db.query(
      `GRANT SELECT (id,kind,app_user_id,system_key) ON ${schema}.actor TO ${role}`,
    );
    await db.query(
      `GRANT SELECT,INSERT,UPDATE ON ${schema}.auth_session TO ${role}`,
    );
    const sequence = (
      await db.query("SELECT pg_get_serial_sequence($1,'id') AS name", [
        `${schema}.auth_session`,
      ])
    ).rows[0].name as string;
    await db.query(`GRANT USAGE ON SEQUENCE ${sequence} TO ${role}`);
    await db.query(
      `GRANT EXECUTE ON FUNCTION ${schema}.staff_has_active_membership(bigint) TO ${role}`,
    );
    // Reject inherited PUBLIC access to unrelated global/tenant tables or schema CREATE.
    const unsafe = await db.query(
      `SELECT has_schema_privilege($1,$2,'CREATE') OR EXISTS (
      SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname=$2 AND c.relkind='r'
      AND c.relname NOT IN ('actor','app_user','auth_session') AND has_table_privilege($1,c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE')) AS unsafe`,
      [
        roleName,
        (await db.query("SELECT current_schema() AS name")).rows[0].name,
      ],
    );
    if (unsafe.rows[0].unsafe)
      throw new Error("Staff role has unrelated privileges");
    await db.query(
      `GRANT EXECUTE ON FUNCTION ${schema}.record_authentication_event(bigint,bigint,text,uuid) TO ${role}`,
    );
    const contextFunction = await db.query("SELECT to_regprocedure($1) AS fn", [
      `${schema}.staff_context_tenants(text)`,
    ]);
    if (contextFunction.rows[0].fn)
      await db.query(
        `GRANT EXECUTE ON FUNCTION ${schema}.staff_context_tenants(text), ${schema}.staff_context_locations(text,bigint), ${schema}.staff_context_selection(text,bigint,bigint) TO ${role}`,
      );
    await db.query("COMMIT");
  } catch (error) {
    await db.query("ROLLBACK");
    throw error;
  } finally {
    await db.end();
  }
}
provision().catch(() => {
  console.error("Staff authentication role provisioning failed");
  process.exitCode = 1;
});

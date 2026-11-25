import { Client } from "pg";

/** Execute as schema owner after migrations; never run using a tenant connection. */
export async function provisionPlatformAuthRole(
  connectionString: string,
  roleName: string,
  password: string,
  tenantRoleName: string,
  tenantPassword: string,
  staffRoleName: string,
  staffPassword: string,
): Promise<void> {
  if (
    !/^[a-z][a-z0-9_]{0,62}$/.test(roleName) ||
    roleName === tenantRoleName ||
    roleName === staffRoleName ||
    !tenantPassword ||
    !staffPassword ||
    password === tenantPassword ||
    password === staffPassword ||
    !/^[A-Za-z0-9]{16,}$/.test(password)
  )
    throw new Error("Invalid platform role configuration");
  const owner = new URL(connectionString);
  if (
    decodeURIComponent(owner.username) === roleName ||
    (owner.password && decodeURIComponent(owner.password) === password)
  )
    throw new Error("Platform role must differ from schema owner");
  const client = new Client({ connectionString });
  await client.connect();
  try {
    await client.query("BEGIN");
    const schemaName = (await client.query("SELECT current_schema() AS name"))
      .rows[0].name as string;
    const schema = '"' + schemaName.replace(/"/g, '""') + '"';
    const role = '"' + roleName + '"';
    const found = await client.query(
      "SELECT shobj_description(oid, 'pg_authid') AS marker FROM pg_roles WHERE rolname=$1",
      [roleName],
    );
    if (found.rowCount) {
      if (found.rows[0].marker !== "Go Electric platform authentication role")
        throw new Error(
          "Existing role is not managed by platform authentication",
        );
      const unsafe = await client.query(
        `SELECT EXISTS (SELECT 1 FROM pg_auth_members m JOIN pg_roles r ON (r.oid=m.member OR r.oid=m.roleid) WHERE r.rolname=$1)
        OR EXISTS (SELECT 1 FROM pg_class c JOIN pg_roles r ON r.oid=c.relowner WHERE r.rolname=$1)
        OR EXISTS (SELECT 1 FROM pg_namespace n JOIN pg_roles r ON r.oid=n.nspowner WHERE r.rolname=$1) AS unsafe`,
        [roleName],
      );
      if (unsafe.rows[0].unsafe) throw new Error("Existing role is unsafe");
    }
    const command = (
      await client.query("SELECT format($1::text,$2::text,$3::text) AS sql", [
        found.rowCount
          ? "ALTER ROLE %I LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS PASSWORD %L"
          : "CREATE ROLE %I LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS PASSWORD %L",
        roleName,
        password,
      ])
    ).rows[0].sql as string;
    await client.query(command);
    await client.query(
      `COMMENT ON ROLE ${role} IS 'Go Electric platform authentication role'`,
    );
    await client.query(
      `REVOKE ALL PRIVILEGES ON SCHEMA ${schema} FROM ${role}`,
    );
    await client.query(
      `REVOKE ALL PRIVILEGES ON ALL TABLES IN SCHEMA ${schema} FROM ${role}`,
    );
    await client.query(
      `REVOKE ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA ${schema} FROM ${role}`,
    );
    await client.query(`GRANT USAGE ON SCHEMA ${schema} TO ${role}`);
    await client.query(
      `GRANT SELECT ON ${schema}.platform_auth_actor, ${schema}.platform_admin, ${schema}.platform_session, ${schema}.platform_mfa_challenge TO ${role}`,
    );
    await client.query(
      `GRANT UPDATE (password_failures,password_locked_until,mfa_last_step,mfa_failures,mfa_locked_until,updated_at,updated_by,version) ON ${schema}.platform_admin TO ${role}`,
    );
    await client.query(
      `GRANT INSERT ON ${schema}.platform_session, ${schema}.platform_mfa_challenge TO ${role}`,
    );
    await client.query(
      `GRANT UPDATE (access_token_hash,refresh_token_hash,access_expires_at,revoked_at,updated_at,updated_by,version) ON ${schema}.platform_session TO ${role}`,
    );
    await client.query(
      `GRANT UPDATE (failed_attempts,consumed_at,updated_at,updated_by,version) ON ${schema}.platform_mfa_challenge TO ${role}`,
    );
    for (const table of [
      "platform_session",
      "platform_mfa_challenge",
      "platform_auth_rate_limit",
    ]) {
      const sequence = (
        await client.query("SELECT pg_get_serial_sequence($1,'id') AS name", [
          `${schema}."${table}"`,
        ])
      ).rows[0].name as string;
      await client.query(`GRANT USAGE ON SEQUENCE ${sequence} TO ${role}`);
    }
    await client.query(
      `GRANT SELECT, INSERT, UPDATE, DELETE ON ${schema}.platform_auth_rate_limit TO ${role}`,
    );
    const authAudit = await client.query(
      "SELECT to_regprocedure($1) IS NOT NULL AS present",
      [`${schema}.record_platform_authentication_event(bigint,text,uuid)`],
    );
    if (!authAudit.rows[0].present)
      throw new Error("Authentication audit function required");
    await client.query(
      `GRANT EXECUTE ON FUNCTION ${schema}.record_platform_authentication_event(bigint,text,uuid) TO ${role}`,
    );
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    await client.end();
  }
}

if (require.main === module) {
  const {
    PLATFORM_AUTH_ROLE,
    PLATFORM_AUTH_PASSWORD,
    TENANT_DB_ROLE,
    TENANT_DB_PASSWORD,
    STAFF_AUTH_DB_ROLE,
    STAFF_AUTH_DB_PASSWORD,
    DATABASE_URL,
  } = process.env;
  if (
    !DATABASE_URL ||
    !PLATFORM_AUTH_ROLE ||
    !PLATFORM_AUTH_PASSWORD ||
    !TENANT_DB_ROLE ||
    !TENANT_DB_PASSWORD ||
    !STAFF_AUTH_DB_ROLE ||
    !STAFF_AUTH_DB_PASSWORD
  ) {
    console.error("Platform role configuration missing");
    process.exitCode = 1;
  } else
    provisionPlatformAuthRole(
      DATABASE_URL,
      PLATFORM_AUTH_ROLE,
      PLATFORM_AUTH_PASSWORD,
      TENANT_DB_ROLE,
      TENANT_DB_PASSWORD,
      STAFF_AUTH_DB_ROLE,
      STAFF_AUTH_DB_PASSWORD,
    ).catch(() => {
      console.error("Platform role provisioning failed");
      process.exitCode = 1;
    });
}

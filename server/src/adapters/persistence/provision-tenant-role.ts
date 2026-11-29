import { Client } from "pg";
import { readConfig } from "../../config";

// Run once after migrations using the separately controlled schema-owner role.
async function provision(): Promise<void> {
  const password = process.env.TENANT_DB_PASSWORD;
  if (!password || !/^[A-Za-z0-9]{16,}$/.test(password))
    throw new Error(
      "TENANT_DB_PASSWORD must contain at least 16 letters or digits",
    );
  const db = new Client({
    connectionString: readConfig(process.env).databaseUrl,
  });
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
    const roleName = process.env.TENANT_DB_ROLE ?? "go_electric_tenant";
    if (!/^[a-z][a-z0-9_]{0,62}$/.test(roleName))
      throw new Error("Invalid tenant role name");
    const role = `"${roleName}"`;
    const found = await db.query("SELECT 1 FROM pg_roles WHERE rolname=$1", [
      roleName,
    ]);
    if (found.rowCount) {
      const unsafe = await db.query(
        `SELECT EXISTS (SELECT 1 FROM pg_auth_members m JOIN pg_roles r ON (r.oid=m.member OR r.oid=m.roleid) WHERE r.rolname=$1) OR
        EXISTS (SELECT 1 FROM pg_class c JOIN pg_roles r ON r.oid=c.relowner WHERE r.rolname=$1) AS unsafe`,
        [roleName],
      );
      if (unsafe.rows[0].unsafe)
        throw new Error("Existing tenant role has memberships or owns objects");
    }
    const command = (
      await db.query(`SELECT format($1::text, $2::text, $3::text) AS sql`, [
        found.rowCount
          ? "ALTER ROLE %I LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS PASSWORD %L"
          : "CREATE ROLE %I LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS PASSWORD %L",
        roleName,
        password,
      ])
    ).rows[0].sql as string;
    await db.query(command);
    await db.query(`REVOKE ALL PRIVILEGES ON SCHEMA ${schema} FROM ${role}`);
    await db.query(`GRANT USAGE ON SCHEMA ${schema} TO ${role}`);
    await db.query(
      `REVOKE ALL PRIVILEGES ON ALL TABLES IN SCHEMA ${schema} FROM ${role}`,
    );
    await db.query(
      `REVOKE ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA ${schema} FROM ${role}`,
    );
    await db.query(
      `GRANT SELECT, INSERT, UPDATE, DELETE ON ${["location", "tenant_membership", "membership_location", "tenant_role", "membership_role", "role_permission", "customer", "customer_contact", "vehicle", "vehicle_customer", "appointment", "service_visit", "visit_handover", "checklist_template", "template_revision", "template_item", "service_operation", "operation_checklist_item", "operation_part", "media_asset", "visit_media", "intake_capture"].map((t) => `${schema}.${t}`).join(",")} TO ${role}`,
    );
    await db.query(`GRANT SELECT ON ${schema}.audit_event TO ${role}`);
    for (const table of [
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
    ]) {
      const sequence = (
        await db.query("SELECT pg_get_serial_sequence($1, 'id') AS name", [
          `${schema}."${table}"`,
        ])
      ).rows[0].name as string;
      await db.query(`GRANT USAGE ON SEQUENCE ${sequence} TO ${role}`);
    }
    await db.query(
      `GRANT EXECUTE ON FUNCTION ${schema}.tenant_context_member(), ${schema}.tenant_context_location() TO ${role}`,
    );
    const permissionFunction = await db.query(
      "SELECT to_regprocedure($1) IS NOT NULL AS present",
      [`${schema}.tenant_has_permission(text,bigint)`],
    );
    if (permissionFunction.rows[0].present) {
      await db.query(
        `GRANT EXECUTE ON FUNCTION ${schema}.tenant_has_permission(text,bigint) TO ${role}`,
      );
    }
    const contextGuard = await db.query("SELECT to_regprocedure($1) AS fn", [
      `${schema}.tenant_assert_staff_session(text)`,
    ]);
    if (contextGuard.rows[0].fn)
      await db.query(
        `GRANT EXECUTE ON FUNCTION ${schema}.tenant_assert_staff_session(text) TO ${role}`,
      );
    const readGuard = await db.query("SELECT to_regprocedure($1) AS fn", [
      `${schema}.tenant_staff_read_allowed(text,bigint)`,
    ]);
    if (readGuard.rows[0].fn)
      await db.query(
        `GRANT EXECUTE ON FUNCTION ${schema}.tenant_staff_read_allowed(text,bigint) TO ${role}`,
      );
    for (const signature of [
      "tenant_create_user(text,text,timestamptz,text)",
      "tenant_reset_user_password(bigint,text,timestamptz)",
      "tenant_settings_read()",
      "tenant_settings_update(bigint,text,text)",
    ]) {
      const result = await db.query("SELECT to_regprocedure($1) AS fn", [
        `${schema}.${signature}`,
      ]);
      if (result.rows[0].fn)
        await db.query(
          `GRANT EXECUTE ON FUNCTION ${schema}.${signature} TO ${role}`,
        );
    }
    await db.query("COMMIT");
  } catch (error) {
    await db.query("ROLLBACK");
    throw error;
  } finally {
    await db.end();
  }
}
provision().catch((error: unknown) => {
  const code =
    typeof error === "object" && error !== null && "code" in error
      ? String(error.code)
      : "unknown";
  console.error("Tenant database role provisioning failed", code);
  process.exitCode = 1;
});

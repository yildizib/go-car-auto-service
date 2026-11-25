import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import { AppModule } from "./app.module";
import { configureApp } from "./app";
import { readConfig, readPlatformConfig } from "./config";
import { createPool } from "./adapters/persistence/create-pool";
import { PgStaffAuthStore } from "./adapters/persistence/staff-auth/store";
import { PgStaffAuthAudit } from "./adapters/persistence/staff-auth/audit";
import { StaffAuthService } from "./application/staff-auth/service";
async function bootstrap() {
  const config = readConfig(process.env);
  const authUrl = process.env.STAFF_AUTH_DATABASE_URL;
  if (!authUrl) throw new Error("STAFF_AUTH_DATABASE_URL is required");
  readConfig({ DATABASE_URL: authUrl });
  const tenantRole = new URL(config.databaseUrl).username;
  const staffRole = new URL(authUrl).username;
  if (!staffRole || staffRole === tenantRole)
    throw new Error("Staff auth requires a distinct database role");
  const platform = readPlatformConfig(process.env, config.databaseUrl, authUrl);
  const authPool = createPool(authUrl);
  const platformPool = createPool(platform.databaseUrl);
  try {
    const system = await authPool.query(
      "SELECT id::text AS id FROM actor WHERE kind='system' AND system_key='system'",
    );
    if (system.rowCount !== 1)
      throw new Error("System audit actor is unavailable to staff auth role");
    const check =
      await platformPool.query(`SELECT current_user AS name,r.rolsuper,r.rolbypassrls,
      has_table_privilege(current_user,'customer','SELECT') AS tenant_read,
      has_table_privilege(current_user,'actor','SELECT') AS actor_read,
      EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname=current_schema() AND c.relname='platform_admin' AND pg_has_role(current_user,c.relowner,'USAGE')) AS owner
      FROM pg_roles r WHERE r.rolname=current_user`);
    const platformRole = check.rows[0];
    if (
      !platformRole ||
      platformRole.name !== platform.role ||
      platformRole.rolsuper ||
      platformRole.rolbypassrls ||
      platformRole.tenant_read ||
      platformRole.actor_read ||
      platformRole.owner
    )
      throw new Error("Invalid platform auth database role");
    if (
      (
        await platformPool.query(
          "SELECT id FROM platform_auth_actor WHERE kind='system' AND system_key='system'",
        )
      ).rowCount !== 1
    )
      throw new Error("Platform system actor unavailable");
    const service = new StaffAuthService(
      new PgStaffAuthStore(authPool),
      new PgStaffAuthAudit(authPool, system.rows[0].id as string),
    );
    const app = await NestFactory.create(
      AppModule.withStaffAuth(service, authPool, {
        pool: platformPool,
        role: platform.role,
        mfaKey: platform.mfaKey,
        rateKey: platform.rateKey,
        trustedProxies: platform.trustedProxies,
      }),
    );
    configureApp(app);
    await app.listen(config.port, "0.0.0.0");
  } catch (error) {
    await Promise.allSettled([authPool.end(), platformPool.end()]);
    throw error;
  }
}
void bootstrap();

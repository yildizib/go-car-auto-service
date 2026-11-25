import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import { AppModule } from "./app.module";
import { configureApp } from "./app";
import { readConfig } from "./config";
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
  const authPool = createPool(authUrl);
  try {
    const system = await authPool.query(
      "SELECT id::text AS id FROM actor WHERE kind='system' AND system_key='system'",
    );
    if (system.rowCount !== 1)
      throw new Error("System audit actor is unavailable to staff auth role");
    const service = new StaffAuthService(
      new PgStaffAuthStore(authPool),
      new PgStaffAuthAudit(authPool, system.rows[0].id as string),
    );
    const app = await NestFactory.create(
      AppModule.withStaffAuth(service, authPool),
    );
    configureApp(app);
    await app.listen(config.port, "0.0.0.0");
  } catch (error) {
    await authPool.end();
    throw error;
  }
}
void bootstrap();

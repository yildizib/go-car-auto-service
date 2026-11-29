import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import { randomUUID } from "node:crypto";
import { AppModule } from "./app.module";
import { configureApp } from "./app";
import { readRuntimeConfig } from "./config";
import {
  createRuntimeSources,
  createSupportSource,
  createDirectorySource,
  createSupportLifecycleSource,
  ScopedDataSource,
} from "./adapters/persistence/orm/runtime-sources";
import {
  OrmStaffAuthAudit,
  OrmStaffAuthStore,
} from "./adapters/persistence/staff-auth/orm-store";
import { StaffContextService } from "./application/staff-context/service";
import { OrmStaffContextStore } from "./adapters/persistence/staff-context/store";
import { StaffAuthService } from "./application/staff-auth/service";
import { ActorEntity } from "./adapters/persistence/orm/actor.entity";
import {
  staffRepository,
  withStaffTransaction,
} from "./adapters/persistence/staff-auth/orm-scope";
import { PlatformAuth } from "./application/platform-auth/platform-auth";
import { OrmPlatformAuth } from "./adapters/persistence/platform-auth/orm-platform-auth";
import { OrmPlatformIpLimiter } from "./adapters/persistence/platform-auth/orm-platform-ip-limiter";
import { OrmSupportRead } from "./adapters/persistence/support-read/orm-support-read";
import { withPlatformScope } from "./adapters/persistence/platform-auth/orm-platform-scope";

async function systemActor(
  source: ScopedDataSource<"staff">,
  role: string,
): Promise<string> {
  return withStaffTransaction(source, role, async (manager) => {
    const actor = await staffRepository(manager, ActorEntity).findOne({
      select: { id: true },
      where: { kind: "system", systemKey: "system" },
    });
    if (!actor) throw new Error("System audit actor is unavailable");
    return actor.id;
  });
}

async function platformSystemActor(
  source: ScopedDataSource<"platform">,
  role: string,
): Promise<void> {
  await withPlatformScope(
    source,
    role,
    randomUUID(),
    "platform.runtime.bootstrap",
    () => new Date(),
    async () => undefined,
  );
}

async function destroySources(
  sources: Array<
    ScopedDataSource<
      | "tenant"
      | "staff"
      | "platform"
      | "support"
      | "directory"
      | "supportLifecycle"
    >
  >,
): Promise<void> {
  await Promise.allSettled(
    sources.map(async ({ dataSource }) => {
      if (dataSource.isInitialized) await dataSource.destroy();
    }),
  );
}

export async function bootstrap(
  env: NodeJS.ProcessEnv = process.env,
  listen = true,
) {
  const config = readRuntimeConfig(env);
  const acquired: Array<
    ScopedDataSource<
      | "tenant"
      | "staff"
      | "platform"
      | "support"
      | "directory"
      | "supportLifecycle"
    >
  > = [];
  let sources:
    | {
        tenant: ScopedDataSource<"tenant">;
        staff: ScopedDataSource<"staff">;
        platform: ScopedDataSource<"platform">;
        support: ScopedDataSource<"support">;
        directory: ScopedDataSource<"directory">;
        supportLifecycle: ScopedDataSource<"supportLifecycle">;
      }
    | undefined;
  let app: Awaited<ReturnType<typeof NestFactory.create>> | undefined;
  try {
    const apiSources = await createRuntimeSources(
      {
        tenant: config.tenant.databaseUrl,
        staff: config.staff.databaseUrl,
        platform: config.platform.databaseUrl,
      },
      {
        tenant: config.tenant.role,
        staff: config.staff.role,
        platform: config.platform.role,
      },
      true,
    );
    acquired.push(...Object.values(apiSources));
    const supportSource = await createSupportSource(
      config.support.databaseUrl,
      config.support.role,
    );
    acquired.push(supportSource);
    const directory = await createDirectorySource(
      config.directory.databaseUrl,
      config.directory.role,
    );
    acquired.push(directory);
    const supportLifecycle = await createSupportLifecycleSource(
      config.supportLifecycle.databaseUrl,
      config.supportLifecycle.role,
    );
    acquired.push(supportLifecycle);
    sources = {
      ...apiSources,
      support: supportSource,
      directory,
      supportLifecycle,
    };
    const system = await systemActor(sources.staff, config.staff.role);
    await platformSystemActor(sources.platform, config.platform.role);
    const service = new StaffAuthService(
      new OrmStaffAuthStore(sources.staff, config.staff.role),
      new OrmStaffAuthAudit(sources.staff, config.staff.role, system),
    );
    const platform = new PlatformAuth(
      new OrmPlatformAuth(sources.platform, config.platform.role),
      config.platformMfaKey,
    );
    const support = new OrmSupportRead(sources.support, config.support.role);
    app = await NestFactory.create(
      AppModule.withRuntime(
        sources,
        service,
        {
          auth: platform,
          limiter: new OrmPlatformIpLimiter(
            sources.platform,
            config.platform.role,
            config.platformRateKey,
          ),
          trustedProxies: config.trustedProxies,
        },
        support,
        new StaffContextService(
          service,
          new OrmStaffContextStore(sources.staff, config.staff.role),
        ),
        config.directory.role,
        config.supportLifecycle.role,
        env,
      ),
      { abortOnError: false, bodyParser: false },
    );
    configureApp(app);
    if (listen) await app.listen(config.port, "0.0.0.0");
    return app;
  } catch (error) {
    if (app) await app.close().catch(() => undefined);
    await destroySources(acquired);
    throw error;
  }
}
if (require.main === module)
  void bootstrap().catch(() => {
    console.error("API startup failed");
    process.exitCode = 1;
  });

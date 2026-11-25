import { DynamicModule, Module, OnApplicationShutdown } from "@nestjs/common";
import { Pool } from "pg";
import { HealthController } from "./adapters/http/health.controller";
import { PlatformAuthModule } from "./adapters/http/platform-auth/platform-auth.module";
import { StaffAuthModule } from "./adapters/http/staff-auth/module";
import { createPool } from "./adapters/persistence/create-pool";
import { PostgresHealth } from "./adapters/persistence/postgres-health";
import { CheckReadiness } from "./application/check-readiness";
import { readConfig } from "./config";
import { StaffAuthService } from "./application/staff-auth/service";
const POOL = Symbol("POOL");
@Module({
  controllers: [HealthController],
  providers: [
    {
      provide: POOL,
      useFactory: () => createPool(readConfig(process.env).databaseUrl),
    },
    {
      provide: CheckReadiness,
      inject: [POOL],
      useFactory: (pool: Pool) => new CheckReadiness(new PostgresHealth(pool)),
    },
    {
      provide: "POOL_SHUTDOWN",
      inject: [POOL],
      useFactory: (pool: Pool): OnApplicationShutdown => ({
        onApplicationShutdown: () => pool.end(),
      }),
    },
  ],
})
export class AppModule {
  static withStaffAuth(
    service: StaffAuthService,
    authPool: Pool,
    platform: {
      pool: Pool;
      role: string;
      mfaKey: Buffer;
      rateKey: Buffer;
      trustedProxies: string;
    },
  ): DynamicModule {
    return {
      module: AppModule,
      imports: [
        StaffAuthModule.register(service),
        PlatformAuthModule.register(
          platform.pool,
          platform.role,
          platform.mfaKey,
          platform.rateKey,
          platform.trustedProxies,
        ),
      ],
      providers: [
        {
          provide: "PLATFORM_AUTH_POOL_SHUTDOWN",
          useValue: {
            onApplicationShutdown: () => platform.pool.end(),
          } satisfies OnApplicationShutdown,
        },
        {
          provide: "STAFF_AUTH_POOL_SHUTDOWN",
          useValue: {
            onApplicationShutdown: () => authPool.end(),
          } satisfies OnApplicationShutdown,
        },
      ],
    };
  }
}

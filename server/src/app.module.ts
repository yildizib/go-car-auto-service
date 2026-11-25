import { DynamicModule, Module, OnApplicationShutdown } from "@nestjs/common";
import { Pool } from "pg";
import { HealthController } from "./adapters/http/health.controller";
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
  ): DynamicModule {
    return {
      module: AppModule,
      imports: [StaffAuthModule.register(service)],
      providers: [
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

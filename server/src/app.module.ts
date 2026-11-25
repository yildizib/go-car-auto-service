import { Module, OnApplicationShutdown } from "@nestjs/common";
import { Pool } from "pg";
import { HealthController } from "./adapters/http/health.controller";
import { createPool } from "./adapters/persistence/create-pool";
import { PostgresHealth } from "./adapters/persistence/postgres-health";
import { CheckReadiness } from "./application/check-readiness";
import { readConfig } from "./config";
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
export class AppModule {}

import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { createApp } from '../../src/app/app.js';
import { startPostgres, type TestPostgres } from './postgres.js';
import { ProbeModule } from './probe.controller.js';
import { Seeder } from './seed.js';
import { applyTestEnv } from './test-env.js';

export interface TestApp {
  app: NestFastifyApplication;
  pg: TestPostgres;
  seed: Seeder;
  stop(): Promise<void>;
}

/** Postgres container + the real Nest app on the app role + a seeder that works across tenants. */
export async function startTestApp(): Promise<TestApp> {
  const pg = await startPostgres();
  applyTestEnv(pg.appUrl);
  const app = await createApp([ProbeModule]);
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
  const seed = new Seeder(pg.appUrl);
  return {
    app,
    pg,
    seed,
    stop: async () => {
      await seed.close();
      await app.close();
      await pg.stop();
    },
  };
}

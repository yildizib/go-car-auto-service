import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app/app.js';
import { startPostgres, type TestPostgres } from './support/postgres.js';
import { applyTestEnv } from './support/test-env.js';

describe('GET /api/v1/health', () => {
  let pgc: TestPostgres;
  let app: NestFastifyApplication;

  beforeAll(async () => {
    pgc = await startPostgres();
    applyTestEnv(pgc.appUrl);
    app = await createApp();
    await app.init();
    await app.getHttpAdapter().getInstance().ready();
  });

  afterAll(async () => {
    await app?.close();
  });

  it('returns 200 with db up as the app role', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/v1/health' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ status: 'ok', db: 'up' });
  });

  it('returns 503 with db down once the database is gone', async () => {
    await pgc.stop();
    const res = await app.inject({ method: 'GET', url: '/api/v1/health' });
    expect(res.statusCode).toBe(503);
    expect(res.json()).toMatchObject({ status: 'degraded', db: 'down' });
  });
});

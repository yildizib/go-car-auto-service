import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startTestApp, type TestApp } from '../support/app.js';
import { platformSignIn } from './helpers.js';

const URL = '/api/v1/platform/system-health';

describe('platform system health', () => {
  let t: TestApp;
  let dir: string;
  let token: string;

  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'ge-health-int-'));
    const now = new Date().toISOString();
    await writeFile(
      join(dir, '.status.json'),
      JSON.stringify({
        generatedAt: now,
        dump: { lastOkAt: now, bytes: 10, lastError: null },
        offsite: { enabled: false, lastOkAt: null, lastError: null },
        disk: { backupFreeBytes: 5, backupTotalBytes: 10 },
      }),
    );
    await writeFile(join(dir, '.alert-state'), JSON.stringify({ state: 'ok', since: now }));
    process.env.STATUS_DIR = dir;
    t = await startTestApp();
    token = (await platformSignIn(t, 'health-root', '10.7.0.1')).token;
  }, 120_000);
  afterAll(async () => {
    delete process.env.STATUS_DIR;
    await t.stop();
    await rm(dir, { recursive: true, force: true });
  });

  it('answers a platform token with the health summary', async () => {
    const res = await t.app.inject({
      method: 'GET',
      url: URL,
      headers: { authorization: `Bearer ${token}` },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({
      state: 'ok',
      dump: { bytes: 10 },
      offsite: { enabled: false },
      disk: { backup: { freeBytes: 5, totalBytes: 10, freePercent: 50 } },
    });
  });

  it('refuses a request with no token', async () => {
    const res = await t.app.inject({ method: 'GET', url: URL });
    expect(res.statusCode).toBe(401);
  });
});

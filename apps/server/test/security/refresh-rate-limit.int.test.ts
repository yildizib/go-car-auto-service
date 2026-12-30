import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startTestApp, type TestApp } from '../support/app.js';

const MAX = 10;

describe('refresh rate limit', () => {
  let t: TestApp;
  beforeAll(async () => {
    t = await startTestApp();
  }, 120_000);
  afterAll(async () => {
    await t.stop();
  });

  it.each([
    ['/api/v1/auth/refresh', '10.7.0.1'],
    ['/api/v1/platform/auth/refresh', '10.7.0.2'],
  ])('the refresh route %s returns 429 after the per-minute limit', async (url, ip) => {
    for (let i = 0; i < MAX; i++) {
      const res = await t.app.inject({ method: 'POST', url, remoteAddress: ip });
      expect(res.statusCode).toBe(401);
    }
    const res = await t.app.inject({ method: 'POST', url, remoteAddress: ip });
    expect(res.statusCode).toBe(429);
    expect(res.json()).toEqual({ code: 'rate_limited' });
  });
});

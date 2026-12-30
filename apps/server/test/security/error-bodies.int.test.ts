import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startTestApp, type TestApp } from '../support/app.js';

const LEAKS = [/\bat .*\(/u, /node_modules/u, /\.[cm]?[jt]s:\d+/u, /\b(select|insert|update) /iu];

describe('error bodies', () => {
  let t: TestApp;
  beforeAll(async () => {
    t = await startTestApp();
  }, 120_000);
  afterAll(async () => {
    await t.stop();
  });

  it('error bodies never carry stack frames, paths or SQL', async () => {
    const cases = [
      await t.app.inject({ method: 'GET', url: '/api/v1/no-such-route' }),
      await t.app.inject({
        method: 'POST',
        url: '/api/v1/auth/login',
        headers: { 'content-type': 'application/json' },
        payload: '{"loginName":',
        remoteAddress: '10.9.1.1',
      }),
      await t.app.inject({
        method: 'POST',
        url: '/api/v1/auth/login',
        payload: { loginName: 42 },
        remoteAddress: '10.9.1.2',
      }),
      await t.app.inject({ method: 'GET', url: '/api/v1/probe/read' }),
      await t.app.inject({
        method: 'GET',
        url: '/api/v1/visits/not-a-uuid',
        headers: { authorization: 'Bearer garbage' },
      }),
    ];
    for (const res of cases) {
      expect(res.statusCode).toBeGreaterThanOrEqual(400);
      const body = res.body;
      for (const leak of LEAKS) expect(body, `${res.statusCode} ${body}`).not.toMatch(leak);
    }
  });
});

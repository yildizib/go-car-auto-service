import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startTestApp, type TestApp } from '../support/app.js';
import { platformSignIn } from '../platform/helpers.js';

const PW = 'correct-horse-1';

describe('token confusion', () => {
  let t: TestApp;
  let staffAccess: string;
  let staffRefresh: string;
  let platformAccess: string;
  let platformRefresh: string;

  beforeAll(async () => {
    t = await startTestApp();
    const tenant = await t.seed.tenant('T');
    const location = await t.seed.location(tenant, 'L');
    const user = await t.seed.user('confuse', PW);
    await t.seed.membership(tenant, user, 'Confuse', { locationIds: [location] });
    const login = await t.app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { loginName: 'confuse', password: PW },
      remoteAddress: '10.8.0.1',
    });
    staffAccess = login.json<{ accessToken: string }>().accessToken;
    const cookies = login.headers['set-cookie'];
    staffRefresh = (Array.isArray(cookies) ? cookies : [String(cookies)])
      .find((c) => c.startsWith('ge_rt='))!
      .split(';')[0]!
      .slice('ge_rt='.length);
    const platform = await platformSignIn(t, 'confuse-root', '10.8.0.2');
    platformAccess = platform.token;
    platformRefresh = platform.refreshCookie;
  }, 120_000);
  afterAll(async () => {
    await t.stop();
  });

  const get = (url: string, token: string) =>
    t.app.inject({ method: 'GET', url, headers: { authorization: `Bearer ${token}` } });

  it('a refresh cookie is not accepted as a bearer token', async () => {
    expect(staffRefresh).not.toBe('');
    expect(platformRefresh).not.toBe('');
    expect((await get('/api/v1/auth/me', staffRefresh)).statusCode).toBe(401);
    expect((await get('/api/v1/platform/auth/me', platformRefresh)).statusCode).toBe(401);
  });

  it('an access token is not accepted as a refresh cookie', async () => {
    const staff = await t.app.inject({
      method: 'POST',
      url: '/api/v1/auth/refresh',
      headers: { cookie: `ge_rt=${staffAccess}` },
      remoteAddress: '10.8.0.3',
    });
    expect(staff.statusCode).toBe(401);
    const platform = await t.app.inject({
      method: 'POST',
      url: '/api/v1/platform/auth/refresh',
      headers: { cookie: `ge_prt=${platformAccess}` },
      remoteAddress: '10.8.0.4',
    });
    expect(platform.statusCode).toBe(401);
  });
});

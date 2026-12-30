import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { createApp } from '../../src/app/app.js';
import { startTestApp, type TestApp } from '../support/app.js';

const PW = 'correct-horse-1';

describe('session cookies', () => {
  let t: TestApp;
  let secureApp: NestFastifyApplication;

  const signIn = async (app: NestFastifyApplication, ip: string) => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { loginName: 'cookie', password: PW },
      remoteAddress: ip,
    });
    expect(res.statusCode).toBe(200);
    const cookies = res.headers['set-cookie'];
    return (Array.isArray(cookies) ? cookies : [String(cookies)]).find((c) =>
      c.startsWith('ge_rt='),
    )!;
  };

  beforeAll(async () => {
    t = await startTestApp();
    const tenant = await t.seed.tenant('T');
    const location = await t.seed.location(tenant, 'L');
    const user = await t.seed.user('cookie', PW);
    await t.seed.membership(tenant, user, 'Cookie', { locationIds: [location] });
    // The default configuration (COOKIE_SECURE unset) must produce Secure cookies.
    delete process.env.COOKIE_SECURE;
    secureApp = await createApp();
    await secureApp.init();
    await secureApp.getHttpAdapter().getInstance().ready();
  }, 120_000);
  afterAll(async () => {
    await secureApp.close();
    await t.stop();
  });

  it('session cookies are Secure by default and Secure can only be turned off explicitly', async () => {
    const secure = await signIn(secureApp, '10.9.2.1');
    expect(secure).toMatch(/; HttpOnly/u);
    expect(secure).toMatch(/; Secure/u);
    expect(secure).toMatch(/; SameSite=Strict/u);
    expect(secure).toMatch(/; Path=\/api\/v1\/auth/u);

    process.env.COOKIE_SECURE = 'false';
    const insecureApp = await createApp();
    await insecureApp.init();
    await insecureApp.getHttpAdapter().getInstance().ready();
    try {
      const plain = await signIn(insecureApp, '10.9.2.2');
      expect(plain).toMatch(/; HttpOnly/u);
      expect(plain).not.toMatch(/; Secure/u);
    } finally {
      await insecureApp.close();
    }
  });
});

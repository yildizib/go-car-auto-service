import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startTestApp, type TestApp } from '../support/app.js';

const PW = 'correct-horse-1';
let ipCounter = 10;
const nextIp = () => `10.1.0.${++ipCounter}`;

function decode(token: string): Record<string, unknown> {
  return JSON.parse(Buffer.from(token.split('.')[1]!, 'base64url').toString('utf8')) as Record<
    string,
    unknown
  >;
}

function cookieValue(setCookie: string | string[] | undefined, name: string): string | undefined {
  const all = Array.isArray(setCookie) ? setCookie : setCookie ? [setCookie] : [];
  const line = all.find((c) => c.startsWith(`${name}=`));
  return line?.split(';')[0]?.slice(name.length + 1);
}

describe('staff authentication', () => {
  let t: TestApp;
  let tenantA: string;
  let tenantB: string;
  let locationA1: string;

  const post = (
    url: string,
    payload: unknown,
    opts: { ip?: string; cookie?: string; token?: string } = {},
  ) =>
    t.app.inject({
      method: 'POST',
      url: `/api/v1/auth${url}`,
      payload: payload as object,
      remoteAddress: opts.ip ?? nextIp(),
      headers: {
        ...(opts.cookie ? { cookie: `ge_rt=${opts.cookie}` } : {}),
        ...(opts.token ? { authorization: `Bearer ${opts.token}` } : {}),
      },
    });

  beforeAll(async () => {
    t = await startTestApp();
    tenantA = await t.seed.tenant('Tenant A');
    tenantB = await t.seed.tenant('Tenant B');
    locationA1 = await t.seed.location(tenantA, 'A One');
    const locationB1 = await t.seed.location(tenantB, 'B One');

    const ayse = await t.seed.user('ayse', PW);
    await t.seed.membership(tenantA, ayse, 'Ayse A', { locationIds: [locationA1] });
    await t.seed.membership(tenantB, ayse, 'Ayse B', { locationIds: [locationB1] });

    const bora = await t.seed.user('bora', PW);
    await t.seed.membership(tenantA, bora, 'Bora', { locationIds: [locationA1] });

    await t.seed.user('mehmet', 'temp-password-16', {
      mustChange: true,
      tempExpiresAt: new Date(Date.now() + 60 * 60 * 1000),
    });
    const mehmet = (
      await t.seed.query<{ id: string }>("select id from app_user where login_name = 'mehmet'")
    )[0]!.id;
    await t.seed.membership(tenantA, mehmet, 'Mehmet', { locationIds: [locationA1] });

    await t.seed.user('zeynep', 'temp-password-16', {
      mustChange: true,
      tempExpiresAt: new Date(Date.now() - 60 * 60 * 1000),
    });
    await t.seed.user('pasif', PW, { status: 'inactive' });
    await t.seed.platformAdmin(await t.seed.user('root', PW));
  });

  afterAll(async () => {
    await t?.stop();
  });

  it('login with one membership returns a tenant-scoped token and Set-Cookie ge_rt; HttpOnly; SameSite=Strict; Path=/api/v1/auth', async () => {
    const res = await post('/login', { loginName: 'bora', password: PW });
    expect(res.statusCode).toBe(200);
    const body = res.json<{ accessToken: string; session: Record<string, unknown> }>();
    const claims = decode(body.accessToken);
    expect(claims).toMatchObject({ aud: 'ge-staff', tid: tenantA });
    expect(claims.mid).toBeTypeOf('string');
    expect(claims.lid).toBe(locationA1);
    expect(claims.pwd).toBeUndefined();
    expect(body.session).toMatchObject({ tenantId: tenantA, passwordChangeRequired: false });
    const setCookie = String(res.headers['set-cookie']);
    expect(setCookie).toMatch(/^ge_rt=[^;]+/);
    expect(setCookie).toContain('HttpOnly');
    expect(setCookie).toContain('SameSite=Strict');
    expect(setCookie).toContain('Path=/api/v1/auth');
    expect(setCookie).not.toContain('Secure'); // COOKIE_SECURE=false in the test env
  });

  it('login with two memberships returns a token without tid and lists both memberships', async () => {
    const res = await post('/login', { loginName: 'AYSE', password: PW });
    expect(res.statusCode).toBe(200);
    const body = res.json<{
      accessToken: string;
      session: { memberships: unknown[]; tenantId: unknown; permissions: unknown[] };
    }>();
    expect(decode(body.accessToken).tid).toBeUndefined();
    expect(body.session.tenantId).toBeNull();
    expect(body.session.memberships).toHaveLength(2);
    expect(body.session.permissions).toEqual([]);
  });

  it('wrong password, unknown user, inactive user and platform admin all return 401 invalid_credentials', async () => {
    for (const body of [
      { loginName: 'bora', password: 'wrong-password-1' },
      { loginName: 'nobody', password: PW },
      { loginName: 'pasif', password: PW },
      { loginName: 'root', password: PW },
    ]) {
      const res = await post('/login', body);
      expect(res.statusCode).toBe(401);
      expect(res.json()).toEqual({ code: 'invalid_credentials' });
    }
  });

  it('expired temporary password returns 401 temporary_password_expired', async () => {
    const res = await post('/login', { loginName: 'zeynep', password: 'temp-password-16' });
    expect(res.statusCode).toBe(401);
    expect(res.json()).toEqual({ code: 'temporary_password_expired' });
  });

  it('temporary password login sets passwordChangeRequired and pwd claim', async () => {
    const res = await post('/login', { loginName: 'mehmet', password: 'temp-password-16' });
    expect(res.statusCode).toBe(200);
    const body = res.json<{ accessToken: string; session: { passwordChangeRequired: boolean } }>();
    expect(body.session.passwordChangeRequired).toBe(true);
    expect(decode(body.accessToken).pwd).toBe(true);
  });

  it('password change rejects a new password shorter than 10 or equal to the current one (400)', async () => {
    const login = await post('/login', { loginName: 'mehmet', password: 'temp-password-16' });
    const token = login.json<{ accessToken: string }>().accessToken;
    const short = await post(
      '/password',
      { currentPassword: 'temp-password-16', newPassword: 'short' },
      { token },
    );
    expect(short.statusCode).toBe(400);
    const same = await post(
      '/password',
      { currentPassword: 'temp-password-16', newPassword: 'temp-password-16' },
      { token },
    );
    expect(same.statusCode).toBe(400);
  });

  it('password change clears the flag and returns a token without pwd', async () => {
    const user = await t.seed.user('selin', 'temp-password-16', {
      mustChange: true,
      tempExpiresAt: new Date(Date.now() + 3600_000),
    });
    await t.seed.membership(tenantA, user, 'Selin', { locationIds: [locationA1] });
    const first = await post('/login', { loginName: 'selin', password: 'temp-password-16' });
    const otherCookie = cookieValue(first.headers['set-cookie'], 'ge_rt')!;
    const token = first.json<{ accessToken: string }>().accessToken;
    // a second session that the change must revoke
    const second = await post('/login', { loginName: 'selin', password: 'temp-password-16' });
    const secondCookie = cookieValue(second.headers['set-cookie'], 'ge_rt')!;

    const wrong = await post(
      '/password',
      { currentPassword: 'not-the-password', newPassword: 'brand-new-password' },
      { token },
    );
    expect(wrong.statusCode).toBe(401);

    const res = await post(
      '/password',
      { currentPassword: 'temp-password-16', newPassword: 'brand-new-password' },
      { token },
    );
    expect(res.statusCode).toBe(200);
    const body = res.json<{ accessToken: string; session: { passwordChangeRequired: boolean } }>();
    expect(body.session.passwordChangeRequired).toBe(false);
    expect(decode(body.accessToken).pwd).toBeUndefined();

    expect(
      (await post('/login', { loginName: 'selin', password: 'brand-new-password' })).statusCode,
    ).toBe(200);
    expect(
      (await post('/login', { loginName: 'selin', password: 'temp-password-16' })).statusCode,
    ).toBe(401);
    expect((await post('/refresh', {}, { cookie: secondCookie })).statusCode).toBe(401);
    expect((await post('/refresh', {}, { cookie: otherCookie })).statusCode).toBe(200);
  });

  it('refresh rotates the cookie and the old cookie then revokes the family (second refresh with the old cookie 401 session_revoked, and the new cookie also 401)', async () => {
    const login = await post('/login', { loginName: 'bora', password: PW });
    const oldCookie = cookieValue(login.headers['set-cookie'], 'ge_rt')!;
    const refreshed = await post('/refresh', {}, { cookie: oldCookie });
    expect(refreshed.statusCode).toBe(200);
    const newCookie = cookieValue(refreshed.headers['set-cookie'], 'ge_rt')!;
    expect(newCookie).not.toBe(oldCookie);
    expect(refreshed.json<{ accessToken: string }>().accessToken).toBeTypeOf('string');

    const replay = await post('/refresh', {}, { cookie: oldCookie });
    expect(replay.statusCode).toBe(401);
    expect(replay.json()).toMatchObject({ code: 'session_revoked' });
    expect((await post('/refresh', {}, { cookie: newCookie })).statusCode).toBe(401);
  });

  it('refresh without or with an unknown cookie returns 401', async () => {
    expect((await post('/refresh', {})).statusCode).toBe(401);
    expect((await post('/refresh', {}, { cookie: 'unknown-token' })).statusCode).toBe(401);
  });

  it('logout clears the cookie and refresh then returns 401', async () => {
    const login = await post('/login', { loginName: 'bora', password: PW });
    const cookie = cookieValue(login.headers['set-cookie'], 'ge_rt')!;
    const out = await post('/logout', {}, { cookie });
    expect(out.statusCode).toBe(204);
    expect(String(out.headers['set-cookie'])).toMatch(/ge_rt=;/);
    expect((await post('/refresh', {}, { cookie })).statusCode).toBe(401);
  });

  it('GET /me returns the session view for a valid token and 401 without one', async () => {
    const login = await post('/login', { loginName: 'bora', password: PW });
    const token = login.json<{ accessToken: string }>().accessToken;
    const me = await t.app.inject({
      method: 'GET',
      url: '/api/v1/auth/me',
      headers: { authorization: `Bearer ${token}` },
    });
    expect(me.statusCode).toBe(200);
    expect(me.json()).toMatchObject({ user: { loginName: 'bora' }, tenantId: tenantA });
    const anon = await t.app.inject({ method: 'GET', url: '/api/v1/auth/me' });
    expect(anon.statusCode).toBe(401);
  });

  it('the 11th login within a minute from one IP returns 429', async () => {
    const ip = '10.9.9.9';
    for (let i = 0; i < 10; i++) {
      const res = await post('/login', { loginName: 'bora', password: 'wrong-password-1' }, { ip });
      expect(res.statusCode).toBe(401);
    }
    const res = await post('/login', { loginName: 'bora', password: PW }, { ip });
    expect(res.statusCode).toBe(429);
    expect(res.json()).toEqual({ code: 'rate_limited' });
  });

  it('login writes auth.login.succeeded and failed audit rows without the password', async () => {
    const secret = 'audit-probe-password-9';
    await post('/login', { loginName: 'bora', password: secret });
    await post('/login', { loginName: 'bora', password: PW });
    const rows = await t.seed.query<{
      action: string;
      after_data: unknown;
      request_id: string | null;
    }>("select action, after_data, request_id from audit_event where action like 'auth.login.%'");
    expect(rows.some((r) => r.action === 'auth.login.failed')).toBe(true);
    expect(rows.some((r) => r.action === 'auth.login.succeeded')).toBe(true);
    expect(rows.every((r) => r.request_id !== null)).toBe(true);
    expect(JSON.stringify(rows)).not.toContain(secret);
    expect(JSON.stringify(rows)).not.toContain(PW);
    const failed = rows.find((r) => r.action === 'auth.login.failed');
    expect(failed?.after_data).toEqual({ loginName: 'bora' });
  });

  it('a successful login resets failed_login_count', async () => {
    const ip = nextIp();
    await post('/login', { loginName: 'bora', password: 'wrong-password-1' }, { ip });
    await post('/login', { loginName: 'bora', password: PW }, { ip });
    const [row] = await t.seed.query<{ failed_login_count: number }>(
      "select failed_login_count from app_user where login_name = 'bora'",
    );
    expect(row?.failed_login_count).toBe(0);
  });
});

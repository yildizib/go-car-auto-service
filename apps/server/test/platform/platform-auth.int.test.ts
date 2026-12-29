import { execFile } from 'node:child_process';
import { resolve } from 'node:path';
import { promisify } from 'node:util';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { totpCode } from '../../src/security/totp.js';
import { openSecret } from '../../src/security/secret-box.js';
import { startTestApp, type TestApp } from '../support/app.js';
import { TEST_SECRETS } from '../support/test-env.js';

const run = promisify(execFile);
const CLI = resolve(import.meta.dirname, '../../dist/cli/create-platform-admin.js');
const PW = 'platform-pass-123';
let ipCounter = 40;
const nextIp = () => `10.2.0.${++ipCounter}`;

function cookieValue(setCookie: string | string[] | undefined, name: string) {
  const all = Array.isArray(setCookie) ? setCookie : setCookie ? [setCookie] : [];
  return all.find((c) => c.startsWith(`${name}=`));
}

describe('platform administration sign-in', () => {
  let t: TestApp;

  const post = (
    url: string,
    payload?: unknown,
    opts: { cookie?: string; token?: string; ip?: string } = {},
  ) =>
    t.app.inject({
      method: 'POST',
      url: `/api/v1/platform/auth${url}`,
      ...(payload === undefined ? {} : { payload: payload as object }),
      remoteAddress: opts.ip ?? nextIp(),
      headers: {
        ...(opts.cookie ? { cookie: `ge_prt=${opts.cookie}` } : {}),
        ...(opts.token ? { authorization: `Bearer ${opts.token}` } : {}),
      },
    });

  async function adminSecret(login: string): Promise<Buffer> {
    const [row] = await t.seed.query<{ totp_secret_enc: Buffer }>(
      `select pa.totp_secret_enc from platform_admin pa join app_user u on u.id = pa.user_id
       where lower(u.login_name) = lower($1)`,
      [login],
    );
    return openSecret(row!.totp_secret_enc, TEST_SECRETS.TOTP_ENCRYPTION_KEY);
  }

  /**
   * Codes for the current step and the next one. Each sign-in must use a step newer than the
   * last accepted one, so the tests spend them in order: `current`, then `next`.
   */
  const codes = (secret: Buffer) => {
    const now = Math.floor(Date.now() / 30_000);
    return { current: totpCode(secret, now), next: totpCode(secret, now + 1) };
  };

  beforeAll(async () => {
    // The CLI test runs the compiled entry point, so make sure dist is current.
    await run('pnpm', ['exec', 'tsc', '-p', 'tsconfig.build.json'], {
      cwd: resolve(import.meta.dirname, '../..'),
    });
    t = await startTestApp();
  }, 180_000);
  afterAll(async () => {
    await t.stop();
  });

  async function signIn(login: string, code: string) {
    const first = await post('/login', { loginName: login, password: PW });
    const { challengeToken } = first.json<{ challengeToken: string }>();
    return post('/totp', { challengeToken, code });
  }

  it('CLI creates an admin and prints an otpauth URI', async () => {
    const child = promisify(execFile)('node', [CLI, '--login', 'root'], {
      env: { ...process.env, ...TEST_SECRETS, DATABASE_URL: t.pg.appUrl },
    });
    child.child.stdin!.end(`${PW}\n`);
    const { stdout } = await child;
    expect(stdout).toMatch(/otpauth:\/\/totp\/.*secret=[A-Z2-7]+/);
    const rows = await t.seed.query('select 1 from platform_admin');
    expect(rows).toHaveLength(1);
    // Secret is stored sealed, never in the clear.
    const secret = await adminSecret('root');
    expect(secret).toHaveLength(20);
    expect(stdout).not.toContain(PW);
  }, 60_000);

  it('CLI refuses an existing login', async () => {
    const child = promisify(execFile)('node', [CLI, '--login', 'ROOT'], {
      env: { ...process.env, ...TEST_SECRETS, DATABASE_URL: t.pg.appUrl },
    });
    child.child.stdin!.end(`${PW}\n`);
    const failure = (await child.then(
      () => null,
      (e: { code: number; stderr: string }) => e,
    ))!;
    expect(failure.code).toBe(1);
    expect(failure.stderr).toContain('login already exists');
  }, 60_000);

  it('password step returns only a challenge token, not a session', async () => {
    const res = await post('/login', { loginName: 'root', password: PW });
    expect(res.statusCode).toBe(200);
    expect(Object.keys(res.json<object>())).toEqual(['challengeToken']);
    expect(cookieValue(res.headers['set-cookie'], 'ge_prt')).toBeUndefined();
  });

  it('valid TOTP returns access token and ge_prt cookie with Path=/api/v1/platform/auth', async () => {
    const secret = await adminSecret('root');
    const res = await signIn('root', codes(secret).current);
    expect(res.statusCode).toBe(200);
    const body = res.json<{ accessToken: string; admin: { loginName: string } }>();
    expect(body.accessToken).toBeTruthy();
    expect(body.admin.loginName).toBe('root');
    const cookie = cookieValue(res.headers['set-cookie'], 'ge_prt')!;
    expect(cookie).toMatch(/Path=\/api\/v1\/platform\/auth/);
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=Strict/i);
    const me = await t.app.inject({
      method: 'GET',
      url: '/api/v1/platform/auth/me',
      headers: { authorization: `Bearer ${body.accessToken}` },
    });
    expect(me.statusCode).toBe(200);
    expect(me.json<{ loginName: string }>().loginName).toBe('root');
    const [stored] = await t.seed.query<{ totp_last_step: string }>(
      'select totp_last_step from platform_admin',
    );
    expect(Number(stored!.totp_last_step)).toBeGreaterThan(0);
  });

  it('reused TOTP code is rejected (401)', async () => {
    const secret = await adminSecret('root');
    const res = await signIn('root', codes(secret).current);
    expect(res.statusCode).toBe(401);
    expect(res.json()).toEqual({ code: 'invalid_credentials' });
  });

  it('wrong code 401 and audited as platform.mfa.failed', async () => {
    const res = await signIn('root', '000000');
    expect(res.statusCode).toBe(401);
    const rows = await t.seed.query<{ tenant_id: string | null }>(
      "select tenant_id from audit_event where action = 'platform.mfa.failed'",
    );
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.every((r) => r.tenant_id === null)).toBe(true);
  });

  it('wrong password is a generic 401 and audited as platform.login.failed', async () => {
    const res = await post('/login', { loginName: 'root', password: 'not-the-password' });
    expect(res.statusCode).toBe(401);
    expect(res.json()).toEqual({ code: 'invalid_credentials' });
    const rows = await t.seed.query(
      "select 1 from audit_event where action = 'platform.login.failed'",
    );
    expect(rows.length).toBeGreaterThan(0);
  });

  it('a staff user cannot pass platform login (401)', async () => {
    await t.seed.user('staffer', PW);
    const res = await post('/login', { loginName: 'staffer', password: PW });
    expect(res.statusCode).toBe(401);
    expect(res.json()).toEqual({ code: 'invalid_credentials' });
  });

  it('a challenge token is not an access token', async () => {
    const first = await post('/login', { loginName: 'root', password: PW });
    const { challengeToken } = first.json<{ challengeToken: string }>();
    const res = await t.app.inject({
      method: 'GET',
      url: '/api/v1/platform/auth/me',
      headers: { authorization: `Bearer ${challengeToken}` },
    });
    expect(res.statusCode).toBe(401);
  });

  it('platform refresh rotates; reuse revokes', async () => {
    const secret = await adminSecret('root');
    const signed = await signIn('root', codes(secret).next);
    expect(signed.statusCode).toBe(200);
    const first = cookieValue(signed.headers['set-cookie'], 'ge_prt')!.split(';')[0]!.slice(7);

    const rotated = await post('/refresh', undefined, { cookie: first });
    expect(rotated.statusCode).toBe(200);
    const second = cookieValue(rotated.headers['set-cookie'], 'ge_prt')!.split(';')[0]!.slice(7);
    expect(second).not.toBe(first);

    const replay = await post('/refresh', undefined, { cookie: first });
    expect(replay.statusCode).toBe(401);
    const afterReplay = await post('/refresh', undefined, { cookie: second });
    expect(afterReplay.statusCode).toBe(401);
  });

  it('an unknown refresh cookie is rejected on the platform refresh route', async () => {
    const res = await post('/refresh', undefined, { cookie: 'not-a-real-token' });
    expect(res.statusCode).toBe(401);
  });
});

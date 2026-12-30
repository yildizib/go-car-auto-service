import { randomUUID } from 'node:crypto';
import { hashPassword } from '../../src/security/passwords.js';
import { sealSecret } from '../../src/security/secret-box.js';
import { totpCode } from '../../src/security/totp.js';
import type { TestApp } from '../support/app.js';
import { TEST_SECRETS } from '../support/test-env.js';

export const PLATFORM_PW = 'platform-pass-123';

/** Seeds an enrolled platform admin and signs it in through the real two-step flow. */
export async function platformSignIn(
  t: TestApp,
  loginName: string,
  ip: string,
): Promise<{ userId: string; token: string; refreshCookie: string }> {
  const userId = randomUUID();
  const secret = Buffer.from('0123456789abcdef0123');
  await t.seed.query('insert into app_user (id, login_name, password_hash) values ($1, $2, $3)', [
    userId,
    loginName,
    await hashPassword(PLATFORM_PW),
  ]);
  await t.seed.query('insert into platform_admin (user_id, totp_secret_enc) values ($1, $2)', [
    userId,
    sealSecret(secret, TEST_SECRETS.TOTP_ENCRYPTION_KEY),
  ]);
  const first = await t.app.inject({
    method: 'POST',
    url: '/api/v1/platform/auth/login',
    payload: { loginName, password: PLATFORM_PW },
    remoteAddress: ip,
  });
  const second = await t.app.inject({
    method: 'POST',
    url: '/api/v1/platform/auth/totp',
    payload: {
      challengeToken: first.json<{ challengeToken: string }>().challengeToken,
      code: totpCode(secret, Math.floor(Date.now() / 30_000)),
    },
    remoteAddress: ip,
  });
  const setCookie = second.headers['set-cookie'];
  const line = (Array.isArray(setCookie) ? setCookie : [String(setCookie)]).find((c) =>
    c.startsWith('ge_prt='),
  );
  return {
    userId,
    token: second.json<{ accessToken: string }>().accessToken,
    refreshCookie: line?.split(';')[0]?.slice('ge_prt='.length) ?? '',
  };
}

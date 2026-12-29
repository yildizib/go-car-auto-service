import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { signAccess } from '../../src/security/tokens.js';
import { startTestApp, type TestApp } from '../support/app.js';
import { TEST_SECRETS } from '../support/test-env.js';

const PW = 'correct-horse-1';
let ipCounter = 10;
const nextIp = () => `10.3.0.${++ipCounter}`;

describe('staff guard and policies', () => {
  let t: TestApp;
  const ids = {} as Record<string, string>;

  async function login(loginName: string, password = PW): Promise<string> {
    const res = await t.app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { loginName, password },
      remoteAddress: nextIp(),
    });
    expect(res.statusCode).toBe(200);
    return res.json<{ accessToken: string }>().accessToken;
  }

  const get = (url: string, token?: string) =>
    t.app.inject({
      method: 'GET',
      url: `/api/v1${url}`,
      headers: token ? { authorization: `Bearer ${token}` } : {},
    });
  const post = (url: string, token?: string) =>
    t.app.inject({
      method: 'POST',
      url: `/api/v1${url}`,
      headers: token ? { authorization: `Bearer ${token}` } : {},
    });

  beforeAll(async () => {
    t = await startTestApp();
    const a = (ids.tenantA = await t.seed.tenant('Tenant A'));
    const b = (ids.tenantB = await t.seed.tenant('Tenant B'));
    ids.a1 = await t.seed.location(a, 'A One');
    await t.seed.location(a, 'A Two');
    await t.seed.location(b, 'B One');

    const makeUser = async (name: string, perms: string[], locations: string[]) => {
      const userId = await t.seed.user(name, PW);
      const membershipId = await t.seed.membership(a, userId, name, { locationIds: locations });
      const roleId = await t.seed.role(a, membershipId, `${name} role`, perms);
      return { userId, membershipId, roleId };
    };
    Object.assign(ids, {
      admin: (await makeUser('admin', ['user.manage', 'customer.read'], [ids.a1])).membershipId,
      plain: (await makeUser('plain', ['customer.read'], [ids.a1])).membershipId,
      nolocation: (await makeUser('nolocation', ['user.manage'], [])).membershipId,
    });

    const multi = await t.seed.user('multi', PW);
    await t.seed.membership(a, multi, 'Multi A', { locationIds: [ids.a1] });
    await t.seed.membership(b, multi, 'Multi B');

    await t.seed.user('temp', 'temp-password-16', {
      mustChange: true,
      tempExpiresAt: new Date(Date.now() + 3600_000),
    });
    const temp = (
      await t.seed.query<{ id: string }>("select id from app_user where login_name = 'temp'")
    )[0]!.id;
    const tm = await t.seed.membership(a, temp, 'Temp', { locationIds: [ids.a1] });
    await t.seed.role(a, tm, 'temp role', ['user.manage']);
  });

  afterAll(async () => {
    await t?.stop();
  });

  it('no token 401; platform token 401; tampered token 401', async () => {
    expect((await get('/probe/read')).statusCode).toBe(401);

    const admin = await login('admin');
    const { sub } = JSON.parse(Buffer.from(admin.split('.')[1]!, 'base64url').toString()) as {
      sub: string;
    };
    const platform = await signAccess(
      { sub, sid: crypto.randomUUID() },
      'ge-platform',
      TEST_SECRETS.PLATFORM_JWT_SECRET,
    );
    expect((await get('/probe/read', platform)).statusCode).toBe(401);

    const tampered = `${admin.slice(0, -4)}${admin.endsWith('AAAA') ? 'BBBB' : 'AAAA'}`;
    expect((await get('/probe/read', tampered)).statusCode).toBe(401);
    expect((await get('/probe/read', 'garbage')).statusCode).toBe(401);
  });

  it('token with pwd gets 403 password_change_required on probe but 200 on /auth/me', async () => {
    const token = await login('temp', 'temp-password-16');
    const probe = await get('/probe/read', token);
    expect(probe.statusCode).toBe(403);
    expect(probe.json()).toEqual({ code: 'password_change_required' });
    expect((await get('/auth/me', token)).statusCode).toBe(200);
  });

  it('pre-tenant token gets 403 tenant_required on probe but 200 on /auth/me', async () => {
    const token = await login('multi');
    const probe = await get('/probe/read', token);
    expect(probe.statusCode).toBe(403);
    expect(probe.json()).toEqual({ code: 'tenant_required' });
    expect((await get('/auth/me', token)).statusCode).toBe(200);
  });

  it('a permitted request reaches the handler and its queries see only the token tenant', async () => {
    const res = await get('/probe/read', await login('admin'));
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({
      tenantId: ids.tenantA,
      permissions: ['customer.read', 'user.manage'],
      locationCount: 2, // tenant B's location is invisible
    });
  });

  it('missing permission returns 403 forbidden with missing keys', async () => {
    const res = await get('/probe/read', await login('plain'));
    expect(res.statusCode).toBe(403);
    expect(res.json()).toEqual({ code: 'forbidden', missing: ['user.manage'] });
  });

  it('revoking the role permission takes effect on the next request', async () => {
    const token = await login('admin');
    expect((await get('/probe/read', token)).statusCode).toBe(200);
    await t.seed.query(
      `delete from role_permission where permission_key = 'user.manage'
         and role_id = (select role_id from membership_role where membership_id = $1)`,
      [ids.admin],
    );
    expect((await get('/probe/read', token)).statusCode).toBe(403);
  });

  it('deactivated membership, user, or tenant gets 401 on the next request', async () => {
    for (const [name, deactivate, restore] of [
      [
        'plain',
        `update tenant_membership set status = 'inactive' where id = '${ids.plain}'`,
        `update tenant_membership set status = 'active' where id = '${ids.plain}'`,
      ],
      [
        'plain',
        "update app_user set status = 'inactive' where login_name = 'plain'",
        "update app_user set status = 'active' where login_name = 'plain'",
      ],
      [
        'plain',
        `update tenant set status = 'suspended' where id = '${ids.tenantA}'`,
        `update tenant set status = 'active' where id = '${ids.tenantA}'`,
      ],
    ] as const) {
      const token = await login(name);
      expect((await get('/probe/read', token)).statusCode).toBe(403); // plain lacks user.manage: guard passes the identity checks
      await t.seed.query(deactivate);
      const res = await get('/probe/read', token);
      expect(res.statusCode, deactivate).toBe(401);
      await t.seed.query(restore);
    }
  });

  it('location write without active location 409; after location unassigned 403 location_not_assigned', async () => {
    const none = await login('nolocation');
    const res = await post('/probe/location-write', none);
    expect(res.statusCode).toBe(409);
    expect(res.json()).toEqual({ code: 'location_inactive' });

    const admin = await login('admin');
    expect((await post('/probe/location-write', admin)).statusCode).toBe(201);
    await t.seed.query('delete from membership_location where membership_id = $1', [ids.admin]);
    const after = await post('/probe/location-write', admin);
    expect(after.statusCode).toBe(403);
    expect(after.json()).toEqual({ code: 'location_not_assigned' });
    await t.seed.query(
      'insert into membership_location (tenant_id, membership_id, location_id) values ($1, $2, $3)',
      [ids.tenantA, ids.admin, ids.a1],
    );
    await t.seed.query("update location set status = 'inactive' where id = $1", [ids.a1]);
    const inactive = await post('/probe/location-write', admin);
    expect(inactive.statusCode).toBe(409);
    expect(inactive.json()).toEqual({ code: 'location_inactive' });
  });

  it('health stays reachable without a token', async () => {
    expect((await get('/health')).statusCode).toBe(200);
  });
});

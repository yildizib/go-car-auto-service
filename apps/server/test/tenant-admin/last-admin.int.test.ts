import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startTestApp, type TestApp } from '../support/app.js';
import { client, seedTenant } from './helpers.js';

interface UserView {
  membershipId: string;
  version: number;
}

describe('tenant admin: last admin protection', () => {
  let t: TestApp;
  let api: ReturnType<typeof client>;

  beforeAll(async () => {
    t = await startTestApp();
    api = client(t, 44);
  });
  afterAll(async () => {
    await t?.stop();
  });

  const versionOf = async (token: string, membershipId: string) =>
    (await api.call('GET', '/tenant/users', token))
      .json<UserView[]>()
      .find((u) => u.membershipId === membershipId)!.version;

  const activeAdmins = async (tenantId: string, roleId: string) =>
    Number(
      (
        await t.seed.query<{ n: string }>(
          `select count(*) as n from membership_role mr
             join tenant_membership m on m.id = mr.membership_id
             join app_user u on u.id = m.user_id
            where mr.tenant_id = $1 and mr.role_id = $2
              and m.status = 'active' and u.status = 'active'`,
          [tenantId, roleId],
        )
      )[0]!.n,
    );

  it('removing the only admin role 409 last_admin', async () => {
    const x = await seedTenant(t, 'lone1');
    const admin = x.admins[0]!;
    const { token } = await api.login(admin.loginName);
    const res = await api.call('PATCH', `/tenant/users/${admin.membershipId}`, token, {
      roleIds: [],
      version: await versionOf(token, admin.membershipId),
    });
    expect(res.statusCode).toBe(409);
    expect(res.json()).toMatchObject({ code: 'last_admin' });
    expect(await activeAdmins(x.tenantId, x.adminRoleId)).toBe(1);
  });

  it('deactivating the only admin 409 last_admin', async () => {
    const x = await seedTenant(t, 'lone2');
    const admin = x.admins[0]!;
    const { token } = await api.login(admin.loginName);
    const res = await api.call('PATCH', `/tenant/users/${admin.membershipId}`, token, {
      status: 'inactive',
      version: await versionOf(token, admin.membershipId),
    });
    expect(res.statusCode).toBe(409);
    expect(res.json()).toMatchObject({ code: 'last_admin' });
  });

  it('removing one of two admins is allowed', async () => {
    const x = await seedTenant(t, 'pair', { adminCount: 2 });
    const [first, second] = x.admins as [(typeof x.admins)[0], (typeof x.admins)[0]];
    const { token } = await api.login(first.loginName);
    const res = await api.call('PATCH', `/tenant/users/${second.membershipId}`, token, {
      roleIds: [],
      version: await versionOf(token, second.membershipId),
    });
    expect(res.statusCode).toBe(200);
    expect(await activeAdmins(x.tenantId, x.adminRoleId)).toBe(1);
  });

  it('two parallel removals of two admins leave exactly one', async () => {
    const x = await seedTenant(t, 'race', { adminCount: 2 });
    const [first, second] = x.admins as [(typeof x.admins)[0], (typeof x.admins)[0]];
    const [t1, t2] = await Promise.all([api.login(first.loginName), api.login(second.loginName)]);
    const [v1, v2] = await Promise.all([
      versionOf(t1.token, first.membershipId),
      versionOf(t1.token, second.membershipId),
    ]);

    const [r1, r2] = await Promise.all([
      api.call('PATCH', `/tenant/users/${second.membershipId}`, t1.token, {
        roleIds: [],
        version: v2,
      }),
      api.call('PATCH', `/tenant/users/${first.membershipId}`, t2.token, {
        roleIds: [],
        version: v1,
      }),
    ]);
    expect([r1.statusCode, r2.statusCode].sort()).toEqual([200, 409]);
    const loser = r1.statusCode === 409 ? r1 : r2;
    expect(loser.json()).toMatchObject({ code: 'last_admin' });
    expect(await activeAdmins(x.tenantId, x.adminRoleId)).toBe(1);
  });
});

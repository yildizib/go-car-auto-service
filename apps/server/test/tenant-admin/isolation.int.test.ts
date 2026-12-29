import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startTestApp, type TestApp } from '../support/app.js';
import { client, seedTenant, type SeededTenant } from './helpers.js';

describe('tenant admin: isolation', () => {
  let t: TestApp;
  let a: SeededTenant;
  let b: SeededTenant;
  let api: ReturnType<typeof client>;
  let token: string;

  beforeAll(async () => {
    t = await startTestApp();
    api = client(t, 45);
    a = await seedTenant(t, 'iso-a', { timeZone: 'Europe/Istanbul' });
    b = await seedTenant(t, 'iso-b', { timeZone: 'Europe/Madrid' });
    token = (await api.login(a.admins[0]!.loginName)).token;
  });
  afterAll(async () => {
    await t?.stop();
  });

  it('A admin PATCH of B membership/role/location returns 404', async () => {
    const bMember = b.admins[0]!.membershipId;
    expect(
      (await api.call('PATCH', `/tenant/users/${bMember}`, token, { displayName: 'x', version: 1 }))
        .statusCode,
    ).toBe(404);
    expect(
      (await api.call('POST', `/tenant/users/${bMember}/reset-password`, token)).statusCode,
    ).toBe(404);
    expect(
      (await api.call('PATCH', `/tenant/roles/${b.adminRoleId}`, token, { name: 'x', version: 1 }))
        .statusCode,
    ).toBe(404);
    expect(
      (
        await api.call('PATCH', `/tenant/locations/${b.locationId}`, token, {
          name: 'x',
          version: 1,
        })
      ).statusCode,
    ).toBe(404);
  });

  it('GET lists contain only A rows', async () => {
    const users = (await api.call('GET', '/tenant/users', token)).json<{ loginName: string }[]>();
    const roles = (await api.call('GET', '/tenant/roles', token)).json<{ id: string }[]>();
    const locations = (await api.call('GET', '/tenant/locations', token)).json<
      { id: string; timeZone: string }[]
    >();
    expect(users.map((u) => u.loginName)).toEqual(['iso-a-admin1']);
    expect(roles.map((r) => r.id)).toEqual([a.adminRoleId]);
    expect(locations).toMatchObject([{ id: a.locationId, timeZone: 'Europe/Istanbul' }]);
  });

  it("A cannot assign B's location or role to an A user (404)", async () => {
    const withLocation = await api.call('POST', '/tenant/users', token, {
      loginName: 'sneaky1',
      displayName: 'S',
      roleIds: [],
      locationIds: [b.locationId],
    });
    expect(withLocation.statusCode).toBe(404);
    const withRole = await api.call('POST', '/tenant/users', token, {
      loginName: 'sneaky2',
      displayName: 'S',
      roleIds: [b.adminRoleId],
      locationIds: [],
    });
    expect(withRole.statusCode).toBe(404);

    const own = a.admins[0]!.membershipId;
    const patched = await api.call('PATCH', `/tenant/users/${own}`, token, {
      roleIds: [b.adminRoleId],
      version: 1,
    });
    expect(patched.statusCode).toBe(404);
    const created = await t.seed.query('select 1 from app_user where login_name like $1', [
      'sneaky%',
    ]);
    expect(created).toHaveLength(0); // a failed create leaves no user behind
  });
});

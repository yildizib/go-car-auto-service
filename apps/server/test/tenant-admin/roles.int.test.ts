import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startTestApp, type TestApp } from '../support/app.js';
import { client, PW, seedTenant, type SeededTenant } from './helpers.js';

interface RoleView {
  id: string;
  name: string;
  protectedAdmin: boolean;
  status: string;
  permissions: string[];
  version: number;
}

describe('tenant admin: roles', () => {
  let t: TestApp;
  let a: SeededTenant;
  let api: ReturnType<typeof client>;
  let adminToken: string;

  beforeAll(async () => {
    t = await startTestApp();
    api = client(t, 42);
    a = await seedTenant(t, 'ra');
    adminToken = (await api.login(a.admins[0]!.loginName)).token;
  });
  afterAll(async () => {
    await t?.stop();
  });

  it('new role can use catalog keys only (unknown key 400)', async () => {
    const bad = await api.call('POST', '/tenant/roles', adminToken, {
      name: 'Bad',
      permissions: ['root.all'],
    });
    expect(bad.statusCode).toBe(400);

    const ok = await api.call('POST', '/tenant/roles', adminToken, {
      name: 'Reader',
      permissions: ['customer.read', 'visit.read'],
    });
    expect(ok.statusCode).toBe(201);
    expect(ok.json<RoleView>().permissions.sort()).toEqual(['customer.read', 'visit.read']);

    const catalog = await api.call('GET', '/tenant/permissions', adminToken);
    expect(catalog.json<{ permissions: string[] }>().permissions).toContain('audit.read');
  });

  it('protected role permissions cannot change (409 protected_role)', async () => {
    const roles = (await api.call('GET', '/tenant/roles', adminToken)).json<RoleView[]>();
    const admin = roles.find((r) => r.protectedAdmin)!;
    const perms = await api.call('PATCH', `/tenant/roles/${admin.id}`, adminToken, {
      permissions: ['customer.read'],
      version: admin.version,
    });
    expect(perms.statusCode).toBe(409);
    expect(perms.json()).toMatchObject({ code: 'protected_role' });
    const status = await api.call('PATCH', `/tenant/roles/${admin.id}`, adminToken, {
      status: 'inactive',
      version: admin.version,
    });
    expect(status.json()).toMatchObject({ code: 'protected_role' });
    const rename = await api.call('PATCH', `/tenant/roles/${admin.id}`, adminToken, {
      name: 'Owners',
      version: admin.version,
    });
    expect(rename.statusCode).toBe(200);
  });

  it('a role edit is effective on the next request of a member', async () => {
    const userId = await t.seed.user('role-member', PW);
    const membershipId = await t.seed.membership(a.tenantId, userId, 'Member', {
      locationIds: [a.locationId],
    });
    const created = (
      await api.call('POST', '/tenant/roles', adminToken, {
        name: 'Temp role',
        permissions: ['customer.read'],
      })
    ).json<RoleView>();
    await t.seed.query(
      'insert into membership_role (tenant_id, membership_id, role_id) values ($1, $2, $3)',
      [a.tenantId, membershipId, created.id],
    );

    const member = await api.login('role-member');
    const me = async () =>
      (await api.call('GET', '/auth/me', member.token)).json<{
        permissions: string[];
      }>();
    expect((await me()).permissions).toContain('customer.read');

    const patched = await api.call('PATCH', `/tenant/roles/${created.id}`, adminToken, {
      permissions: ['visit.read'],
      version: created.version,
    });
    expect(patched.statusCode).toBe(200);
    const after = (await me()).permissions;
    expect(after).toContain('visit.read');
    expect(after).not.toContain('customer.read');
  });
});

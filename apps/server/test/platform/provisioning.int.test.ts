import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DEFAULT_ROLES } from '../../src/db/schema/permissions-catalog.js';
import { startTestApp, type TestApp } from '../support/app.js';
import { client, seedTenant } from '../tenant-admin/helpers.js';
import { platformSignIn } from './helpers.js';

interface Summary {
  id: string;
  name: string;
  status: string;
  defaultLocale: string;
  locationCount: number;
  activeUserCount: number;
  createdAt: string;
}
interface Provisioned {
  tenant: Summary;
  adminLoginName: string;
  temporaryPassword: string;
}

const request = (name: string, loginName: string) => ({
  name,
  defaultLocale: 'es',
  location: { name: 'Main workshop', timeZone: 'Europe/Madrid' },
  admin: { loginName, displayName: 'First Admin' },
});

describe('tenant provisioning', () => {
  let t: TestApp;
  let platform: { userId: string; token: string };
  const staff = () => client(t, 61);

  const call = (method: 'GET' | 'POST', payload?: unknown, token = platform.token) =>
    t.app.inject({
      method,
      url: '/api/v1/platform/tenants',
      headers: { authorization: `Bearer ${token}` },
      ...(payload === undefined ? {} : { payload: payload as object }),
    });

  beforeAll(async () => {
    t = await startTestApp();
    platform = await platformSignIn(t, 'root', '10.6.0.1');
  }, 120_000);
  afterAll(async () => {
    await t.stop();
  });

  it('provisioning creates tenant, location, four roles and a protected admin', async () => {
    const res = await call('POST', request('Acme EV', 'acme-admin'));
    expect(res.statusCode).toBe(201);
    const body = res.json<Provisioned>();
    expect(body.adminLoginName).toBe('acme-admin');
    expect(body.temporaryPassword).toMatch(/^[A-Za-z0-9]{16}$/);
    expect(body.tenant).toMatchObject({
      name: 'Acme EV',
      status: 'active',
      defaultLocale: 'es',
      locationCount: 1,
      activeUserCount: 1,
    });

    const id = body.tenant.id;
    const locations = await t.seed.query<{ name: string; time_zone: string }>(
      'select name, time_zone from location where tenant_id = $1',
      [id],
    );
    expect(locations).toEqual([{ name: 'Main workshop', time_zone: 'Europe/Madrid' }]);
    const roles = await t.seed.query<{ name: string; protected_admin: boolean }>(
      'select name, protected_admin from tenant_role where tenant_id = $1 order by name',
      [id],
    );
    expect(roles.map((r) => r.name)).toEqual(['Chief', 'Reception', 'Technician', 'Tenant Admin']);
    expect(roles.filter((r) => r.protected_admin).map((r) => r.name)).toEqual(['Tenant Admin']);

    const admin = await t.seed.query<{ role: string; location: string; must: boolean }>(
      `select r.name as role, l.name as location, u.must_change_password as must
         from tenant_membership m
         join app_user u on u.id = m.user_id
         join membership_role mr on mr.membership_id = m.id
         join tenant_role r on r.id = mr.role_id
         join membership_location ml on ml.membership_id = m.id
         join location l on l.id = ml.location_id
        where m.tenant_id = $1`,
      [id],
    );
    expect(admin).toEqual([{ role: 'Tenant Admin', location: 'Main workshop', must: true }]);

    const audit = await t.seed.query<{ tenant_id: string; actor_user_id: string }>(
      "select tenant_id, actor_user_id from audit_event where action = 'platform.tenant.provisioned'",
    );
    expect(audit).toEqual([{ tenant_id: id, actor_user_id: platform.userId }]);
    const audited = await t.seed.query<{ after_data: unknown }>(
      "select after_data from audit_event where action = 'platform.tenant.provisioned'",
    );
    expect(JSON.stringify(audited)).not.toContain(body.temporaryPassword);
  });

  it('role permissions equal DEFAULT_ROLES', async () => {
    const [tenant] = await t.seed.query<{ id: string }>(
      "select id from tenant where name = 'Acme EV'",
    );
    for (const role of DEFAULT_ROLES) {
      const rows = await t.seed.query<{ permission_key: string }>(
        `select rp.permission_key from role_permission rp
           join tenant_role r on r.id = rp.role_id
          where r.tenant_id = $1 and r.name = $2`,
        [tenant!.id, role.name],
      );
      expect(rows.map((r) => r.permission_key).sort(), role.name).toEqual(
        [...role.permissions].sort(),
      );
    }
  });

  it('provisioned admin logs in, must change password, then GET /tenant/users succeeds', async () => {
    const [user] = await t.seed.query<{ temp: Date | null }>(
      "select temp_password_expires_at as temp from app_user where login_name = 'acme-admin'",
    );
    const hours = (user!.temp!.getTime() - Date.now()) / 3_600_000;
    expect(hours).toBeGreaterThan(71);
    expect(hours).toBeLessThanOrEqual(72);

    const created = await call('POST', request('Beta EV', 'beta-admin'));
    const temp = created.json<Provisioned>().temporaryPassword;
    const c = staff();
    const { token } = await c.login('beta-admin', temp);
    expect((await c.call('GET', '/tenant/users', token)).statusCode).toBe(403);

    const changed = await c.call('POST', '/auth/password', token, {
      currentPassword: temp,
      newPassword: 'a-brand-new-password',
    });
    expect(changed.statusCode).toBe(200);
    const fresh = changed.json<{ accessToken: string }>().accessToken;
    const users = await c.call('GET', '/tenant/users', fresh);
    expect(users.statusCode).toBe(200);
    expect(users.json<{ loginName: string }[]>().map((u) => u.loginName)).toEqual(['beta-admin']);
  });

  it('duplicate admin login rolls back the tenant (no tenant row remains)', async () => {
    const res = await call('POST', request('Rolled Back EV', 'ACME-ADMIN'));
    expect(res.statusCode).toBe(409);
    expect(res.json()).toEqual({ code: 'login_taken' });
    const rows = await t.seed.query(
      `select 1 from tenant where name = 'Rolled Back EV'
       union all select 1 from tenant_role r join tenant t on t.id = r.tenant_id
        where t.name = 'Rolled Back EV'`,
    );
    expect(rows).toHaveLength(0);
  });

  it('list returns counts per tenant', async () => {
    const seeded = await seedTenant(t, 'list', { adminCount: 2 });
    await t.seed.query('update location set status = $1 where id = $2', [
      'active',
      seeded.locationId,
    ]);
    const second = await t.seed.location(seeded.tenantId, 'second', { status: 'inactive' });
    expect(second).toBeTruthy();
    await t.seed.query('update tenant_membership set status = $1 where id = $2', [
      'inactive',
      seeded.admins[1]!.membershipId,
    ]);

    const res = await call('GET');
    expect(res.statusCode).toBe(200);
    const list = res.json<Summary[]>();
    const row = list.find((s) => s.id === seeded.tenantId)!;
    expect(row).toMatchObject({ name: 'list tenant', locationCount: 1, activeUserCount: 1 });
    expect(new Date(row.createdAt).getTime()).not.toBeNaN();
    expect(list.map((s) => s.name)).toEqual(
      expect.arrayContaining(['Acme EV', 'Beta EV', 'list tenant']),
    );
  });

  it('rejects an unknown time zone or locale', async () => {
    const badZone = request('Bad Zone', 'zone-admin');
    badZone.location.timeZone = 'Mars/Olympus';
    expect((await call('POST', badZone)).statusCode).toBe(400);
    const badLocale = { ...request('Bad Locale', 'locale-admin'), defaultLocale: 'fr' };
    expect((await call('POST', badLocale)).statusCode).toBe(400);
  });

  it('refuses a call without a platform token', async () => {
    const res = await t.app.inject({ method: 'GET', url: '/api/v1/platform/tenants' });
    expect(res.statusCode).toBe(401);
  });
});

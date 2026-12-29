import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startTestApp, type TestApp } from '../support/app.js';
import { client, PW, seedTenant, type SeededTenant } from './helpers.js';

interface UserView {
  membershipId: string;
  userId: string;
  loginName: string;
  roleIds: string[];
  locationIds: string[];
  mustChangePassword: boolean;
  version: number;
  status: string;
}

describe('tenant admin: users', () => {
  let t: TestApp;
  let a: SeededTenant;
  let b: SeededTenant;
  let api: ReturnType<typeof client>;
  let adminToken: string;

  beforeAll(async () => {
    t = await startTestApp();
    api = client(t, 41);
    a = await seedTenant(t, 'ua');
    b = await seedTenant(t, 'ub');
    adminToken = (await api.login(a.admins[0]!.loginName)).token;
  });
  afterAll(async () => {
    await t?.stop();
  });

  const create = (loginName: string, extra: object = {}) =>
    api.call('POST', '/tenant/users', adminToken, {
      loginName,
      displayName: `Name ${loginName}`,
      roleIds: [],
      locationIds: [a.locationId],
      ...extra,
    });

  it('create user returns a 16-char temporary password once and GET never returns it', async () => {
    const res = await create('new-staff');
    expect(res.statusCode).toBe(201);
    const body = res.json<{ user: UserView; temporaryPassword: string }>();
    expect(body.temporaryPassword).toMatch(/^[A-Za-z0-9]{16}$/);
    expect(body.user.mustChangePassword).toBe(true);
    expect(body.user.locationIds).toEqual([a.locationId]);

    const list = await api.call('GET', '/tenant/users', adminToken);
    expect(list.statusCode).toBe(200);
    expect(list.body).not.toContain(body.temporaryPassword);
    expect(list.body).not.toContain('temporaryPassword');
    expect(list.json<UserView[]>().some((u) => u.loginName === 'new-staff')).toBe(true);
  });

  it('created user can log in and must change password', async () => {
    const created = (await create('first-login')).json<{ temporaryPassword: string }>();
    const login = await api.login('first-login', created.temporaryPassword);
    expect(
      login.res.json<{ session: { passwordChangeRequired: boolean } }>().session,
    ).toMatchObject({ passwordChangeRequired: true });
  });

  it('attach existing login from another tenant without new password', async () => {
    const userId = await t.seed.user('shared-person', PW);
    await t.seed.membership(b.tenantId, userId, 'Shared in B', { locationIds: [b.locationId] });

    const res = await create('shared-person');
    expect(res.statusCode).toBe(201);
    const body = res.json<{ user: UserView; temporaryPassword: string | null }>();
    expect(body.temporaryPassword).toBeNull();
    expect(body.user.userId).toBe(userId);
    expect(body.user.mustChangePassword).toBe(false);
    await api.login('shared-person'); // the old password still works
  });

  it('an attached login cannot be password-reset by the attaching tenant (409 shared_login)', async () => {
    const userId = await t.seed.user('borrowed-person', PW);
    await t.seed.membership(b.tenantId, userId, 'Borrowed in B', { locationIds: [b.locationId] });
    const attached = (await create('borrowed-person')).json<{ user: UserView }>();
    const reset = await api.call(
      'POST',
      `/tenant/users/${attached.user.membershipId}/reset-password`,
      adminToken,
    );
    expect(reset.statusCode).toBe(409);
    expect(reset.json()).toMatchObject({ code: 'shared_login' });
    await api.login('borrowed-person'); // the password is untouched
  });

  it('duplicate login in same tenant 409 login_taken', async () => {
    expect((await create('dupe')).statusCode).toBe(201);
    const again = await create('DUPE');
    expect(again.statusCode).toBe(409);
    expect(again.json()).toMatchObject({ code: 'login_taken' });
  });

  it("reset password revokes the user's sessions", async () => {
    const created = (await create('resettable')).json<{
      user: UserView;
      temporaryPassword: string;
    }>();
    const first = await api.login('resettable', created.temporaryPassword);
    expect((await api.call('GET', '/auth/me', first.token)).statusCode).toBe(200);

    const reset = await api.call(
      'POST',
      `/tenant/users/${created.user.membershipId}/reset-password`,
      adminToken,
    );
    expect(reset.statusCode).toBe(200);
    const { temporaryPassword } = reset.json<{ temporaryPassword: string }>();
    expect(temporaryPassword).toMatch(/^[A-Za-z0-9]{16}$/);
    expect(temporaryPassword).not.toBe(created.temporaryPassword);

    expect((await api.call('GET', '/auth/me', first.token)).statusCode).toBe(401);
    const refreshed = await t.app.inject({
      method: 'POST',
      url: '/api/v1/auth/refresh',
      headers: { cookie: `ge_rt=${first.cookie}` },
    });
    expect(refreshed.statusCode).toBe(401);
    await api.login('resettable', temporaryPassword);
  });

  it('PATCH updates name, roles, locations and bumps the version; audit rows carry no secrets', async () => {
    const created = (await create('patchable')).json<{ user: UserView }>();
    const extra = await t.seed.location(a.tenantId, 'ua second');
    const res = await api.call('PATCH', `/tenant/users/${created.user.membershipId}`, adminToken, {
      displayName: 'Renamed',
      roleIds: [a.adminRoleId],
      locationIds: [a.locationId, extra],
      version: created.user.version,
    });
    expect(res.statusCode).toBe(200);
    const view = res.json<UserView & { displayName: string }>();
    expect(view).toMatchObject({ displayName: 'Renamed', roleIds: [a.adminRoleId] });
    expect(view.locationIds.sort()).toEqual([a.locationId, extra].sort());
    expect(view.version).toBe(created.user.version + 1);

    const audit = await t.seed.query<{ action: string; blob: string }>(
      `select action, (coalesce(before_data::text,'') || coalesce(after_data::text,'')) as blob
         from audit_event where subject_id = $1 order by occurred_at`,
      [created.user.membershipId],
    );
    expect(audit.map((r) => r.action)).toEqual(['user.created', 'user.updated']);
    expect(audit.map((r) => r.blob).join()).not.toMatch(
      /passwordHash|password_hash|temporaryPassword|argon2/i,
    );
  });
  it('stale version 409 version_conflict', async () => {
    const created = (await create('stale-user')).json<{ user: UserView }>();
    const ok = await api.call('PATCH', `/tenant/users/${created.user.membershipId}`, adminToken, {
      displayName: 'Fresh',
      version: created.user.version,
    });
    expect(ok.statusCode).toBe(200);
    const stale = await api.call(
      'PATCH',
      `/tenant/users/${created.user.membershipId}`,
      adminToken,
      {
        displayName: 'Stale',
        version: created.user.version,
      },
    );
    expect(stale.statusCode).toBe(409);
    expect(stale.json()).toMatchObject({ code: 'version_conflict' });

    const role = (
      await api.call('POST', '/tenant/roles', adminToken, { name: 'Stale role', permissions: [] })
    ).json<{ id: string; version: number }>();
    await api.call('PATCH', `/tenant/roles/${role.id}`, adminToken, {
      name: 'Stale role 2',
      version: role.version,
    });
    const staleRole = await api.call('PATCH', `/tenant/roles/${role.id}`, adminToken, {
      name: 'Stale role 3',
      version: role.version,
    });
    expect(staleRole.json()).toMatchObject({ code: 'version_conflict' });

    const loc = (
      await api.call('POST', '/tenant/locations', adminToken, {
        name: 'Stale loc',
        timeZone: 'UTC',
      })
    ).json<{ id: string; version: number }>();
    await api.call('PATCH', `/tenant/locations/${loc.id}`, adminToken, {
      name: 'Stale loc 2',
      version: loc.version,
    });
    const staleLoc = await api.call('PATCH', `/tenant/locations/${loc.id}`, adminToken, {
      name: 'Stale loc 3',
      version: loc.version,
    });
    expect(staleLoc.json()).toMatchObject({ code: 'version_conflict' });
  });
});

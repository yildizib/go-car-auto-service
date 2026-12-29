import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startTestApp, type TestApp } from '../support/app.js';
import { client, PW, seedTenant, type SeededTenant } from './helpers.js';

interface LocationView {
  id: string;
  name: string;
  timeZone: string;
  status: string;
  version: number;
}

describe('tenant admin: locations', () => {
  let t: TestApp;
  let a: SeededTenant;
  let api: ReturnType<typeof client>;
  let adminToken: string;

  beforeAll(async () => {
    t = await startTestApp();
    api = client(t, 43);
    a = await seedTenant(t, 'la');
    adminToken = (await api.login(a.admins[0]!.loginName)).token;
  });
  afterAll(async () => {
    await t?.stop();
  });

  it('invalid time zone 400', async () => {
    const bad = await api.call('POST', '/tenant/locations', adminToken, {
      name: 'Nowhere',
      timeZone: 'Mars/Base',
    });
    expect(bad.statusCode).toBe(400);
    const ok = await api.call('POST', '/tenant/locations', adminToken, {
      name: 'Madrid',
      timeZone: 'Europe/Madrid',
    });
    expect(ok.statusCode).toBe(201);
    const list = (await api.call('GET', '/tenant/locations', adminToken)).json<LocationView[]>();
    expect(list.map((l) => l.name).sort()).toEqual(['Madrid', 'la location']);
  });

  it('deactivated location disappears from selection and blocks the active session', async () => {
    const userId = await t.seed.user('loc-user', PW);
    const second = await t.seed.location(a.tenantId, 'second site');
    const membershipId = await t.seed.membership(a.tenantId, userId, 'Loc user', {
      locationIds: [a.locationId, second],
    });
    await t.seed.role(a.tenantId, membershipId, 'Loc role', ['customer.read', 'user.manage']);

    const user = await api.login('loc-user');
    const sel = await api.call('POST', '/auth/session/location', user.token, {
      locationId: second,
    });
    expect(sel.statusCode).toBe(200);
    const token = sel.json<{ accessToken: string }>().accessToken;

    const current = (await api.call('GET', '/tenant/locations', adminToken))
      .json<LocationView[]>()
      .find((l) => l.id === second)!;
    const off = await api.call('PATCH', `/tenant/locations/${second}`, adminToken, {
      status: 'inactive',
      version: current.version,
    });
    expect(off.statusCode).toBe(200);

    const me = (await api.call('GET', '/auth/me', token)).json<{
      locations: { id: string }[];
      activeLocation: unknown;
    }>();
    expect(me.locations.map((l) => l.id)).not.toContain(second);
    expect(me.activeLocation).not.toMatchObject({ id: second });
    const blocked = await api.call('POST', '/probe/location-write', token);
    expect(blocked.statusCode).toBe(409);
    expect(blocked.json()).toMatchObject({ code: 'location_inactive' });
    const again = await api.call('POST', '/auth/session/location', user.token, {
      locationId: second,
    });
    expect(again.statusCode).toBe(409);
    expect(again.json()).toMatchObject({ code: 'location_inactive' });
  });
});

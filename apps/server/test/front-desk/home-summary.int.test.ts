import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startTestApp, type TestApp } from '../support/app.js';
import {
  frontDeskClient,
  PW,
  RECEPTION_PERMS,
  seedFrontDesk,
  type FrontDeskTenant,
} from './helpers.js';

interface Summary {
  openVisitsHere?: { count: number; items: { id: string; locationId: string; plate: string }[] };
  openVisitsTenant?: { count: number };
  scheduledAppointments?: { count: number; items: { id: string; scheduledAt: string }[] };
  registry?: { vehicles?: number; customers?: number };
}

describe('front desk: home summary', () => {
  let t: TestApp;
  let a: FrontDeskTenant;
  let b: FrontDeskTenant;
  let api: ReturnType<typeof frontDeskClient>;
  let atL1: string;
  let atL2: string;
  let atB: string;
  let chief: string;
  let n = 0;

  const summary = async (token: string) => api.call('GET', '/home/summary', token);
  const body = async (token: string) => (await summary(token)).json<Summary>();

  const userWith = async (tenant: FrontDeskTenant, name: string, perms: string[]) => {
    const loginName = `${name}-${tenant.tenantId.slice(0, 6)}`;
    const userId = await t.seed.user(loginName, PW);
    const membershipId = await t.seed.membership(tenant.tenantId, userId, name, {
      locationIds: [tenant.l1],
    });
    await t.seed.role(tenant.tenantId, membershipId, `${name} role`, perms);
    return api.tokenAt(loginName, tenant.l1);
  };

  const pair = async (token: string) => {
    const customerId = (
      await api.call('POST', '/customers', token, { kind: 'person', displayName: `Home ${++n}` })
    ).json<{ customer: { id: string } }>().customer.id;
    const vehicleId = (
      await api.call('POST', '/vehicles', token, { plate: `HOM${n}`, customerId })
    ).json<{ id: string }>().id;
    return { customerId, vehicleId };
  };
  const openVisit = async (token: string, appointmentId?: string) => {
    const res = await api.call('POST', '/visits', token, {
      ...(await pair(token)),
      odometerKm: 1000,
      dropoff: { name: 'Driver', phone: '+90 555 000 0000' },
      ...(appointmentId ? { appointmentId } : {}),
    });
    expect(res.statusCode).toBe(201);
    return res.json<{ visit: { id: string } }>().visit.id;
  };
  const book = async (token: string, scheduledAt: string, extra: object = {}) => {
    const res = await api.call('POST', '/appointments', token, { scheduledAt, ...extra });
    expect(res.statusCode).toBe(201);
    return res.json<{ id: string }>().id;
  };
  const versionOf = async (id: string) =>
    Number(
      (
        await t.seed.query<{ version: string }>(`select version from service_visit where id = $1`, [
          id,
        ])
      )[0]!.version,
    );

  beforeAll(async () => {
    t = await startTestApp();
    api = frontDeskClient(t, 84);
    a = await seedFrontDesk(t, 'hs');
    b = await seedFrontDesk(t, 'ht');
    atL1 = await api.tokenAt(a.reception.loginName, a.l1);
    atL2 = await api.tokenAt(a.reception.loginName, a.l2);
    atB = await api.tokenAt(b.reception.loginName, b.l1);
    chief = await userWith(a, 'chief', [...RECEPTION_PERMS, 'visit.close', 'visit.cancel']);
  });
  afterAll(async () => {
    await t?.stop();
  });

  it('returns an empty object to a caller with no keys', async () => {
    const none = await userWith(a, 'nokeys', []);
    const res = await summary(none);
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({});
  });

  it('shows only the sections the held keys guard', async () => {
    const visitsOnly = await body(await userWith(a, 'k-visit', ['visit.read']));
    expect(Object.keys(visitsOnly).sort()).toEqual(['openVisitsHere', 'openVisitsTenant']);
    const apptOnly = await body(await userWith(a, 'k-appt', ['appointment.read']));
    expect(Object.keys(apptOnly)).toEqual(['scheduledAppointments']);
    const customersOnly = await body(await userWith(a, 'k-cust', ['customer.read']));
    expect(Object.keys(customersOnly.registry ?? {})).toEqual(['customers']);
    const vehiclesOnly = await body(await userWith(a, 'k-veh', ['vehicle.read']));
    expect(Object.keys(vehiclesOnly.registry ?? {})).toEqual(['vehicles']);
    expect(Object.keys(customersOnly)).toEqual(['registry']);
    expect(Object.keys(vehiclesOnly)).toEqual(['registry']);
  });

  it('counts open visits here and tenant-wide, capping the list at five', async () => {
    const base = await body(atL1);
    const hereBefore = base.openVisitsHere!.count;
    const tenantBefore = base.openVisitsTenant!.count;
    for (let i = 0; i < 6; i++) await openVisit(atL1);
    await openVisit(atL2);
    const l1 = await body(atL1);
    expect(l1.openVisitsHere!.count).toBe(hereBefore + 6);
    expect(l1.openVisitsHere!.items).toHaveLength(5);
    expect(l1.openVisitsHere!.items.every((v) => v.locationId === a.l1)).toBe(true);
    expect(l1.openVisitsTenant!.count).toBe(tenantBefore + 7);
    const l2 = await body(atL2);
    expect(l2.openVisitsHere!.items.every((v) => v.locationId === a.l2)).toBe(true);
    expect(l2.openVisitsTenant!.count).toBe(tenantBefore + 7);
  });

  it('leaves closed and canceled visits out of every open count', async () => {
    const before = await body(atL1);
    const toClose = await openVisit(atL1);
    const toCancel = await openVisit(atL1);
    expect((await body(atL1)).openVisitsHere!.count).toBe(before.openVisitsHere!.count + 2);
    const closed = await api.call('POST', `/visits/${toClose}/close`, chief, {
      version: await versionOf(toClose),
      resultSummary: 'Done',
      pickupName: 'Owner',
    });
    expect(closed.statusCode, closed.payload).toBeLessThan(300);
    const canceled = await api.call('POST', `/visits/${toCancel}/cancel`, chief, {
      version: await versionOf(toCancel),
      cancellationReason: 'Customer changed their mind',
    });
    expect(canceled.statusCode, canceled.payload).toBeLessThan(300);
    const after = await body(atL1);
    expect(after.openVisitsHere!.count).toBe(before.openVisitsHere!.count);
    expect(after.openVisitsTenant!.count).toBe(before.openVisitsTenant!.count);
    const ids = after.openVisitsHere!.items.map((v) => v.id);
    expect(ids).not.toContain(toClose);
    expect(ids).not.toContain(toCancel);
  });

  it('lists scheduled appointments of the active location, soonest first, and drops converted and canceled ones', async () => {
    const before = (await body(atL1)).scheduledAppointments!.count;
    const late = await book(atL1, '2027-09-03T10:00:00.000Z');
    const early = await book(atL1, '2027-09-01T10:00:00.000Z');
    const toConvert = await book(atL1, '2027-09-02T10:00:00.000Z');
    const toCancel = await book(atL1, '2027-09-02T11:00:00.000Z');
    await book(atL2, '2027-09-01T08:00:00.000Z');
    await openVisit(atL1, toConvert);
    const cancelRes = await api.call('POST', `/appointments/${toCancel}/cancel`, atL1, {
      version: 1,
      reason: 'Customer called',
    });
    expect(cancelRes.statusCode).toBe(201);
    const res = await body(atL1);
    expect(res.scheduledAppointments!.count).toBe(before + 2);
    const ids = res.scheduledAppointments!.items.map((x) => x.id);
    expect(ids.indexOf(early)).toBeLessThan(ids.indexOf(late));
    expect(ids).not.toContain(toConvert);
    expect(ids).not.toContain(toCancel);
    const times = res.scheduledAppointments!.items.map((x) => x.scheduledAt);
    expect([...times].sort()).toEqual(times);
  });

  it('counts customers and vehicles of the tenant only', async () => {
    const before = await body(atB);
    await pair(atL1);
    await pair(atL1);
    const after = await body(atB);
    expect(after.registry).toEqual(before.registry);
    const mine = await body(atL1);
    expect(mine.registry!.customers).toBeGreaterThanOrEqual(2);
    expect(mine.registry!.vehicles).toBeGreaterThanOrEqual(2);
  });

  it('never mixes another tenant into the open-visit numbers', async () => {
    const before = await body(atB);
    await openVisit(atL1);
    const after = await body(atB);
    expect(after.openVisitsHere!.count).toBe(before.openVisitsHere!.count);
    expect(after.openVisitsTenant!.count).toBe(before.openVisitsTenant!.count);
  });

  it('requires a session', async () => {
    const res = await t.app.inject({ method: 'GET', url: '/api/v1/home/summary' });
    expect(res.statusCode).toBe(401);
  });

  it('requires an active location', async () => {
    const login = await t.app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { loginName: a.reception.loginName, password: PW },
      remoteAddress: '10.84.9.9',
    });
    const token = login.json<{ accessToken: string }>().accessToken;
    const res = await summary(token);
    expect(res.statusCode).toBe(409);
    expect(res.json()).toMatchObject({ code: 'location_inactive' });
  });
});

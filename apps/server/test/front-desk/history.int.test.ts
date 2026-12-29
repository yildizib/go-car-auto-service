import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startTestApp, type TestApp } from '../support/app.js';
import { frontDeskClient, seedFrontDesk, type FrontDeskTenant } from './helpers.js';

interface HistoryView {
  visits: { id: string; locationId: string; customerName: string }[];
  appointments: { id: string }[];
  associations?: { customer: { id: string }; validTo: string | null }[];
  timeline: { eventCode: string; occurredAt: string; actorName: string }[];
}

describe('front desk: customer and vehicle history', () => {
  let t: TestApp;
  let a: FrontDeskTenant;
  let b: FrontDeskTenant;
  let api: ReturnType<typeof frontDeskClient>;
  let atL1: string;
  let atL2: string;
  let atB: string;
  let owner1: string;
  let owner2: string;
  let vehicleId: string;
  let v1: string;
  let v2: string;

  const hist = (kind: 'customers' | 'vehicles', id: string, token = atL1) =>
    api.call('GET', `/${kind}/${id}/history`, token);
  const intake = (customerId: string, token: string) =>
    api
      .call('POST', '/visits', token, {
        customerId,
        vehicleId,
        odometerKm: 1,
        dropoff: { name: 'D', phone: '+90 555 111 2233' },
      })
      .then((r) => r.json<{ visit: { id: string } }>().visit.id);

  beforeAll(async () => {
    t = await startTestApp();
    api = frontDeskClient(t, 65);
    a = await seedFrontDesk(t, 'hs');
    b = await seedFrontDesk(t, 'ht');
    atL1 = await api.tokenAt(a.reception.loginName, a.l1);
    atL2 = await api.tokenAt(a.reception.loginName, a.l2);
    atB = await api.tokenAt(b.reception.loginName, b.l1);

    const mk = async (name: string) =>
      (await api.call('POST', '/customers', atL1, { kind: 'person', displayName: name })).json<{
        customer: { id: string };
      }>().customer.id;
    owner1 = await mk('History Owner One');
    owner2 = await mk('History Owner Two');
    const veh = (
      await api.call('POST', '/vehicles', atL1, { plate: 'HIST 1', customerId: owner1 })
    ).json<{ id: string; version: number }>();
    vehicleId = veh.id;
    v1 = await intake(owner1, atL1);
    await api.call('PUT', `/vehicles/${vehicleId}/customer`, atL1, {
      customerId: owner2,
      version: veh.version,
    });
    v2 = await intake(owner2, atL2);
  });
  afterAll(async () => {
    await t?.stop();
  });

  it('vehicle history spans both locations and shows the past owner', async () => {
    const res = await hist('vehicles', vehicleId);
    expect(res.statusCode).toBe(200);
    const h = res.json<HistoryView>();
    expect(h.visits.map((v) => v.id).sort()).toEqual([v1, v2].sort());
    expect(new Set(h.visits.map((v) => v.locationId))).toEqual(new Set([a.l1, a.l2]));
    expect(h.associations).toHaveLength(2);
    expect(h.associations?.find((x) => x.customer.id === owner1)?.validTo).not.toBeNull();
    expect(h.associations?.find((x) => x.customer.id === owner2)?.validTo).toBeNull();
  });

  it('customer history shows only that customer visits', async () => {
    const h = (await hist('customers', owner1)).json<HistoryView>();
    expect(h.visits.map((v) => v.id)).toEqual([v1]);
    expect(h.associations).toBeUndefined();
  });

  it('timeline is ordered newest first by server time and names the actor', async () => {
    const h = (await hist('vehicles', vehicleId)).json<HistoryView>();
    const times = h.timeline.map((e) => Date.parse(e.occurredAt));
    expect([...times].sort((x, y) => y - x)).toEqual(times);
    expect(h.timeline.length).toBeGreaterThanOrEqual(4);
    expect(h.timeline.every((e) => e.actorName.length > 0)).toBe(true);
  });

  it('a user without history.read is 403', async () => {
    const ro = await api.tokenAt(a.readOnly.loginName, a.l1);
    expect((await hist('vehicles', vehicleId, ro)).statusCode).toBe(403);
    expect((await hist('customers', owner1, ro)).statusCode).toBe(403);
  });

  it('a foreign tenant id is 404', async () => {
    expect((await hist('vehicles', vehicleId, atB)).statusCode).toBe(404);
    expect((await hist('customers', owner1, atB)).statusCode).toBe(404);
  });
});

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { startTestApp, type TestApp } from '../support/app.js';
import { HistoryWriter } from '../../src/front-desk/history/history.writer.js';
import { frontDeskClient, seedFrontDesk, type FrontDeskTenant } from './helpers.js';

const NID = '12345678901';

interface Detail {
  visit: { id: string; customerName: string; plate: string; locationId: string; status: string };
  handovers: { kind: string; nationalIdMasked: string | null; staffName: string }[];
  timeline: { eventCode: string }[];
}

describe('front desk: visits and intake', () => {
  let t: TestApp;
  let a: FrontDeskTenant;
  let b: FrontDeskTenant;
  let api: ReturnType<typeof frontDeskClient>;
  let atL1: string;
  let atL2: string;
  let atB: string;
  let n = 0;

  const mkCustomer = async (name: string, token = atL1) =>
    (await api.call('POST', '/customers', token, { kind: 'person', displayName: name })).json<{
      customer: { id: string };
    }>().customer.id;
  const mkVehicle = async (customerId: string, token = atL1) => {
    const res = await api.call('POST', '/vehicles', token, {
      plate: `VIS${++n}`,
      customerId,
    });
    return res.json<{ id: string }>().id;
  };
  const pair = async (token = atL1) => {
    const customerId = await mkCustomer(`Visit Owner ${++n}`, token);
    return { customerId, vehicleId: await mkVehicle(customerId, token) };
  };
  const body = (p: { customerId: string; vehicleId: string }, extra: object = {}) => ({
    ...p,
    odometerKm: 12000,
    dropoff: { name: 'Driver', phone: '+90 555 000 0000', nationalId: NID },
    ...extra,
  });
  const open = (payload: object, token = atL1) => api.call('POST', '/visits', token, payload);
  const rows = <T extends object>(sql: string, params: unknown[]) => t.seed.query<T>(sql, params);

  beforeAll(async () => {
    t = await startTestApp();
    api = frontDeskClient(t, 64);
    a = await seedFrontDesk(t, 'vs');
    b = await seedFrontDesk(t, 'vt');
    atL1 = await api.tokenAt(a.reception.loginName, a.l1);
    atL2 = await api.tokenAt(a.reception.loginName, a.l2);
    atB = await api.tokenAt(b.reception.loginName, b.l1);
  });
  afterAll(async () => {
    await t?.stop();
  });

  it('opens a visit with snapshots, a drop-off handover and history, and never exposes the national ID', async () => {
    const p = await pair();
    const res = await open(body(p));
    expect(res.statusCode).toBe(201);
    expect(res.payload).not.toContain(NID);
    const d = res.json<Detail>();
    expect(d.visit.locationId).toBe(a.l1);
    expect(d.visit.plate).toMatch(/^VIS/);
    expect(d.visit.customerName).toMatch(/^Visit Owner/);
    expect(d.handovers).toHaveLength(1);
    expect(d.handovers[0]).toMatchObject({ kind: 'dropoff', nationalIdMasked: '********901' });
    expect(d.timeline.map((e) => e.eventCode).sort()).toEqual([
      'visit.handover.dropoff',
      'visit.opened',
    ]);

    const got = await api.call('GET', `/visits/${d.visit.id}`, atL2);
    expect(got.payload).not.toContain(NID);
    expect(got.json<Detail>().handovers[0]?.nationalIdMasked).toBe('********901');
    const stored = await rows<{ national_id: string }>(
      'select national_id from visit_handover where visit_id = $1',
      [d.visit.id],
    );
    expect(stored[0]?.national_id).toBe(NID);
  });

  it('requires exactly one of odometerKm and odometerUnavailableReason', async () => {
    const p = await pair();
    expect((await open(body(p, { odometerUnavailableReason: 'dash dead' }))).statusCode).toBe(400);
    const none = { ...body(p), odometerKm: undefined };
    expect((await open(none)).statusCode).toBe(400);
    const reasonOnly = { ...none, odometerUnavailableReason: 'dash dead' };
    expect((await open(reasonOnly)).statusCode).toBe(201);
  });

  it('rejects a customer that is not the vehicle primary customer', async () => {
    const p = await pair();
    const other = await mkCustomer('Someone Else');
    const res = await open(body({ customerId: other, vehicleId: p.vehicleId }));
    expect(res.statusCode).toBe(409);
    expect(res.json()).toMatchObject({ code: 'customer_not_current' });
  });

  it('blocks inactive customers and vehicles', async () => {
    const p = await pair();
    const cust = (await api.call('GET', `/customers/${p.customerId}`, atL1)).json<{
      customer?: { version: number };
      version?: number;
    }>();
    const version = cust.customer?.version ?? cust.version ?? 1;
    const off = await api.call('PATCH', `/customers/${p.customerId}`, atL1, {
      status: 'inactive',
      version,
    });
    expect(off.statusCode).toBe(200);
    const res = await open(body(p));
    expect(res.statusCode).toBe(409);
    expect(res.json()).toMatchObject({ code: 'customer_inactive' });

    const q = await pair();
    const veh = (await api.call('GET', `/vehicles/${q.vehicleId}`, atL1)).json<{
      version: number;
    }>();
    await api.call('PATCH', `/vehicles/${q.vehicleId}`, atL1, {
      status: 'inactive',
      version: veh.version,
    });
    const res2 = await open(body(q));
    expect(res2.json()).toMatchObject({ code: 'vehicle_inactive' });
  });

  it('converts an appointment once; two parallel intakes yield one 201 and one 409', async () => {
    const p = await pair();
    const appt = (
      await api.call('POST', '/appointments', atL1, {
        scheduledAt: '2027-09-01T09:00:00.000Z',
        ...p,
      })
    ).json<{ id: string }>();
    const [r1, r2] = await Promise.all([
      open(body(p, { appointmentId: appt.id })),
      open(body(p, { appointmentId: appt.id })),
    ]);
    expect([r1.statusCode, r2.statusCode].sort()).toEqual([201, 409]);
    const loser = r1.statusCode === 409 ? r1 : r2;
    expect(loser.json()).toMatchObject({ code: 'appointment_already_converted' });
    const visits = await rows('select 1 from service_visit where appointment_id = $1', [appt.id]);
    expect(visits).toHaveLength(1);
    const status = await rows<{ status: string }>('select status from appointment where id = $1', [
      appt.id,
    ]);
    expect(status[0]?.status).toBe('converted');
    const hist = await rows(
      'select 1 from record_history where subject_id = $1 and event_code = $2',
      [appt.id, 'appointment.converted'],
    );
    expect(hist).toHaveLength(1);
  });

  it('an appointment of another location is 403 wrong_location', async () => {
    const p = await pair();
    const appt = (
      await api.call('POST', '/appointments', atL2, { scheduledAt: '2027-09-02T09:00:00.000Z' })
    ).json<{ id: string }>();
    const res = await open(body(p, { appointmentId: appt.id }));
    expect(res.statusCode).toBe(403);
    expect(res.json()).toMatchObject({ code: 'wrong_location' });
  });

  it('lists across locations while each write uses the active location', async () => {
    const p1 = await pair();
    const p2 = await pair(atL2);
    const v1 = (await open(body(p1))).json<Detail>().visit;
    const v2 = (await open(body(p2), atL2)).json<Detail>().visit;
    expect(v2.locationId).toBe(a.l2);
    const res = await api.call(
      'GET',
      '/visits?from=2020-01-01T00:00:00.000Z&to=2020-01-02T00:00:00.000Z',
      atL1,
    );
    expect(res.json<unknown[]>()).toHaveLength(0);
    const now = Date.now();
    const from = new Date(now - 86_400_000).toISOString();
    const to = new Date(now + 86_400_000).toISOString();
    const all = await api.call('GET', `/visits?from=${from}&to=${to}`, atL1);
    const ids = all.json<{ id: string }[]>().map((v) => v.id);
    expect(ids).toEqual(expect.arrayContaining([v1.id, v2.id]));
    const only2 = await api.call('GET', `/visits?locationId=${a.l2}&from=${from}&to=${to}`, atL1);
    expect(only2.json<{ id: string }[]>().map((v) => v.id)).toEqual([v2.id]);
  });

  it('foreign tenant customer, vehicle, appointment and visit ids are 404', async () => {
    const mine = await pair();
    const theirs = await pair(atB);
    expect(
      (await open(body({ customerId: theirs.customerId, vehicleId: mine.vehicleId }))).statusCode,
    ).toBe(404);
    expect(
      (await open(body({ customerId: mine.customerId, vehicleId: theirs.vehicleId }))).statusCode,
    ).toBe(404);
    const bVisit = (await open(body(theirs), atB)).json<Detail>().visit.id;
    expect((await api.call('GET', `/visits/${bVisit}`, atL1)).statusCode).toBe(404);
    const bAppt = (
      await api.call('POST', '/appointments', atB, { scheduledAt: '2027-09-03T09:00:00.000Z' })
    ).json<{ id: string }>();
    expect((await open(body(mine, { appointmentId: bAppt.id }))).statusCode).toBe(404);
  });

  it('a failure after the visit insert leaves no visit, handover, history or audit row', async () => {
    const p = await pair();
    const writer = t.app.get(HistoryWriter);
    const spy = vi.spyOn(writer, 'record').mockRejectedValueOnce(new Error('boom'));
    const res = await open(body(p));
    spy.mockRestore();
    expect(res.statusCode).toBe(500);
    expect(
      await rows('select 1 from service_visit where vehicle_id = $1', [p.vehicleId]),
    ).toHaveLength(0);
    expect(
      await rows(
        `select 1 from audit_event where action in ('service_visit.insert','visit_handover.insert') and after_data->>'vehicle_id' = $1`,
        [p.vehicleId],
      ),
    ).toHaveLength(0);
    expect(
      await rows(
        'select 1 from visit_handover h where not exists (select 1 from service_visit v where v.id = h.visit_id)',
        [],
      ),
    ).toHaveLength(0);
  });

  it('a user without visit.create is 403', async () => {
    const ro = await api.tokenAt(a.readOnly.loginName, a.l1);
    const p = await pair();
    expect((await open(body(p), ro)).statusCode).toBe(403);
  });
});

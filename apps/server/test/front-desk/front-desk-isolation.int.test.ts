import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { startTestApp, type TestApp } from '../support/app.js';
import { TxRunner } from '../../src/db/tx/tx-runner.js';
import {
  appointment,
  customer,
  recordHistory,
  serviceVisit,
  vehicle,
} from '../../src/db/schema/index.js';
import { frontDeskClient, seedFrontDesk, type FrontDeskTenant } from './helpers.js';

interface Fixture {
  customerId: string;
  vehicleId: string;
  appointmentId: string;
  visitId: string;
}

describe('front desk: tenant isolation and location rules', () => {
  let t: TestApp;
  let a: FrontDeskTenant;
  let b: FrontDeskTenant;
  let api: ReturnType<typeof frontDeskClient>;
  let atA1: string;
  let atA2: string;
  let atB1: string;
  let fa: Fixture;
  let fb: Fixture;

  async function fixture(token: string, plate: string): Promise<Fixture> {
    const c = (
      await api.call('POST', '/customers', token, { kind: 'person', displayName: `Iso ${plate}` })
    ).json<{ customer: { id: string } }>().customer.id;
    const v = (await api.call('POST', '/vehicles', token, { plate, customerId: c })).json<{
      id: string;
    }>().id;
    const ap = (
      await api.call('POST', '/appointments', token, {
        scheduledAt: '2027-10-01T09:00:00.000Z',
        customerId: c,
        vehicleId: v,
      })
    ).json<{ id: string }>().id;
    // A second appointment is converted into the visit, so `ap` stays scheduled.
    const ap2 = (
      await api.call('POST', '/appointments', token, {
        scheduledAt: '2027-10-01T10:00:00.000Z',
        customerId: c,
        vehicleId: v,
      })
    ).json<{ id: string }>().id;
    const visit = await api.call('POST', '/visits', token, {
      customerId: c,
      vehicleId: v,
      appointmentId: ap2,
      odometerKm: 10,
      dropoff: { name: 'Drop Off', phone: '+90 555 111 2233' },
    });
    expect(visit.statusCode).toBe(201);
    return {
      customerId: c,
      vehicleId: v,
      appointmentId: ap,
      visitId: visit.json<{ visit: { id: string } }>().visit.id,
    };
  }

  beforeAll(async () => {
    t = await startTestApp();
    api = frontDeskClient(t, 66);
    a = await seedFrontDesk(t, 'ia');
    b = await seedFrontDesk(t, 'ib');
    atA1 = await api.tokenAt(a.reception.loginName, a.l1);
    atA2 = await api.tokenAt(a.reception.loginName, a.l2);
    atB1 = await api.tokenAt(b.reception.loginName, b.l1);
    fa = await fixture(atA1, 'ISO A1');
    fb = await fixture(atB1, 'ISO B1');
  });
  afterAll(async () => {
    await t?.stop();
  });

  it('every by-id route answers 404 for another tenant ID', async () => {
    const routes: [string, string, unknown?][] = [
      ['GET', `/customers/${fb.customerId}`],
      ['PATCH', `/customers/${fb.customerId}`, { displayName: 'X', version: 1 }],
      ['GET', `/customers/${fb.customerId}/history`],
      ['GET', `/vehicles/${fb.vehicleId}`],
      ['PATCH', `/vehicles/${fb.vehicleId}`, { make: 'X', version: 1 }],
      ['PUT', `/vehicles/${fb.vehicleId}/customer`, { customerId: fa.customerId, version: 1 }],
      ['GET', `/vehicles/${fb.vehicleId}/history`],
      ['PATCH', `/appointments/${fb.appointmentId}`, { note: 'x', version: 1 }],
      ['POST', `/appointments/${fb.appointmentId}/cancel`, { reason: 'x', version: 1 }],
      ['GET', `/visits/${fb.visitId}`],
    ];
    for (const [method, url, payload] of routes) {
      const res = await api.call(method as 'GET', url, atA1, payload);
      expect([method, url, res.statusCode]).toEqual([method, url, 404]);
    }
  });

  it('foreign IDs inside request bodies answer 404', async () => {
    const at = '2027-10-02T09:00:00.000Z';
    const bodies: [string, unknown][] = [
      ['/appointments', { scheduledAt: at, customerId: fb.customerId }],
      ['/appointments', { scheduledAt: at, vehicleId: fb.vehicleId }],
      [
        '/visits',
        {
          customerId: fa.customerId,
          vehicleId: fb.vehicleId,
          odometerKm: 1,
          dropoff: { name: 'D', phone: '+90 555 111 2233' },
        },
      ],
      [
        '/visits',
        {
          customerId: fb.customerId,
          vehicleId: fa.vehicleId,
          odometerKm: 1,
          dropoff: { name: 'D', phone: '+90 555 111 2233' },
        },
      ],
      ['/vehicles', { plate: 'ISO X1', customerId: fb.customerId }],
    ];
    for (const [url, payload] of bodies) {
      const res = await api.call('POST', url, atA1, payload);
      expect([url, res.statusCode]).toEqual([url, 404]);
    }
  });

  it('lists and searches never contain another tenant rows', async () => {
    const day = '2027-10-01T00:00:00.000Z';
    const next = '2027-10-02T00:00:00.000Z';
    const own = await api.call('GET', '/customers?q=Iso', atA1);
    expect(own.json<{ id: string }[]>().map((x) => x.id)).toEqual([fa.customerId]);
    const veh = await api.call('GET', '/vehicles?q=ISO', atA1);
    expect(veh.json<{ id: string }[]>().map((x) => x.id)).toEqual([fa.vehicleId]);
    const appts = await api.call(
      'GET',
      `/appointments?locationId=${a.l1}&from=${day}&to=${next}`,
      atA1,
    );
    expect(appts.json<{ id: string }[]>().map((x) => x.id)).not.toContain(fb.appointmentId);
    const bAppts = await api.call(
      'GET',
      `/appointments?locationId=${b.l1}&from=${day}&to=${next}`,
      atA1,
    );
    expect(bAppts.json<unknown[]>()).toEqual([]);
    const from = new Date(Date.now() - 3_600_000).toISOString();
    const to = new Date(Date.now() + 3_600_000).toISOString();
    const visits = await api.call('GET', `/visits?from=${from}&to=${to}`, atA1);
    expect(visits.statusCode).toBe(200);
    const ids = visits.json<{ id: string }[]>().map((x) => x.id);
    expect(ids).toContain(fa.visitId);
    expect(ids).not.toContain(fb.visitId);
  });

  it('direct database reads through the tenant transaction see no foreign rows', async () => {
    const runner = t.app.get(TxRunner);
    const ctx = { tenantId: a.tenantId, userId: a.reception.userId, requestId: randomUUID() };
    const seen = await runner.tenant(ctx, async (tx) => ({
      customers: await tx.select({ id: customer.id }).from(customer),
      vehicles: await tx.select({ id: vehicle.id }).from(vehicle),
      appointments: await tx.select({ id: appointment.id }).from(appointment),
      visits: await tx.select({ id: serviceVisit.id }).from(serviceVisit),
      foreignVisit: await tx
        .select({ id: serviceVisit.id })
        .from(serviceVisit)
        .where(eq(serviceVisit.id, fb.visitId)),
      history: await tx.select({ tenantId: recordHistory.tenantId }).from(recordHistory),
    }));
    expect(seen.customers.map((x) => x.id)).not.toContain(fb.customerId);
    expect(seen.vehicles.map((x) => x.id)).not.toContain(fb.vehicleId);
    expect(seen.appointments.map((x) => x.id)).not.toContain(fb.appointmentId);
    expect(seen.visits.map((x) => x.id)).not.toContain(fb.visitId);
    expect(seen.foreignVisit).toEqual([]);
    expect(new Set(seen.history.map((h) => h.tenantId))).toEqual(new Set([a.tenantId]));
  });

  it('writes at another location answer 403 wrong_location', async () => {
    const patch = await api.call('PATCH', `/appointments/${fa.appointmentId}`, atA2, {
      note: 'x',
      version: 1,
    });
    expect(patch.statusCode).toBe(403);
    expect(patch.json()).toMatchObject({ code: 'wrong_location' });

    const cancel = await api.call('POST', `/appointments/${fa.appointmentId}/cancel`, atA2, {
      reason: 'x',
      version: 1,
    });
    expect(cancel.statusCode).toBe(403);
    expect(cancel.json()).toMatchObject({ code: 'wrong_location' });

    const open = await api.call('POST', '/visits', atA2, {
      customerId: fa.customerId,
      vehicleId: fa.vehicleId,
      appointmentId: fa.appointmentId,
      odometerKm: 1,
      dropoff: { name: 'D', phone: '+90 555 111 2233' },
    });
    expect(open.statusCode).toBe(403);
    expect(open.json()).toMatchObject({ code: 'wrong_location' });
  });
});

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startTestApp, type TestApp } from '../support/app.js';
import { frontDeskClient, seedFrontDesk, type FrontDeskTenant } from './helpers.js';

interface VehicleView {
  id: string;
  plate: string;
  vinWarning: boolean;
  version: number;
  currentCustomer: { id: string } | null;
}

describe('front desk: vehicles', () => {
  let t: TestApp;
  let a: FrontDeskTenant;
  let b: FrontDeskTenant;
  let api: ReturnType<typeof frontDeskClient>;
  let rec: string;
  let recB: string;

  const mkVehicle = async (body: object, token = rec) => {
    const res = await api.call('POST', '/vehicles', token, body);
    return { res, view: res.json<VehicleView>() };
  };
  const mkCustomer = async (name: string, token = rec) =>
    (await api.call('POST', '/customers', token, { kind: 'person', displayName: name })).json<{
      customer: { id: string; version: number };
    }>().customer;

  beforeAll(async () => {
    t = await startTestApp();
    api = frontDeskClient(t, 62);
    a = await seedFrontDesk(t, 'va');
    b = await seedFrontDesk(t, 'vb');
    rec = await api.tokenAt(a.reception.loginName, a.l1);
    recB = await api.tokenAt(b.reception.loginName, b.l1);
  });
  afterAll(async () => {
    await t?.stop();
  });

  it('finds a plate regardless of spacing, case and punctuation; foreign plates are accepted', async () => {
    const { res, view } = await mkVehicle({ plate: '34 abc 123', make: 'Tesla', model: 'Model Y' });
    expect(res.statusCode).toBe(201);
    for (const q of ['34-ABC-123', '34abc123', '34 ABC']) {
      const found = await api.call('GET', `/vehicles?q=${encodeURIComponent(q)}`, rec);
      expect(
        found.json<{ id: string }[]>().map((v) => v.id),
        q,
      ).toContain(view.id);
    }
    expect((await mkVehicle({ plate: 'B-AB 1234' })).res.statusCode).toBe(201);
  });

  it('rejects a duplicate VIN in a tenant, allows it in another, and allows missing VINs', async () => {
    const vin = 'WVWZZZ1JZXW000001';
    expect((await mkVehicle({ plate: 'V1', vin })).res.statusCode).toBe(201);
    const dup = await mkVehicle({ plate: 'V2', vin: ` ${vin.toLowerCase()} ` });
    expect(dup.res.statusCode).toBe(409);
    expect(dup.res.json()).toEqual({ code: 'vin_taken' });
    expect((await mkVehicle({ plate: 'V3', vin }, recB)).res.statusCode).toBe(201);
    expect((await mkVehicle({ plate: 'N1' })).res.statusCode).toBe(201);
    expect((await mkVehicle({ plate: 'N2' })).res.statusCode).toBe(201);
  });

  it('warns about a missing or short VIN but still saves', async () => {
    expect((await mkVehicle({ plate: 'W1' })).view.vinWarning).toBe(true);
    expect((await mkVehicle({ plate: 'W2', vin: 'SHORT123' })).view.vinWarning).toBe(true);
    expect((await mkVehicle({ plate: 'W3', vin: 'WVWZZZ1JZXW000009' })).view.vinWarning).toBe(
      false,
    );
  });

  it('changing the primary customer keeps one open and one closed association', async () => {
    const c1 = await mkCustomer('Owner One');
    const c2 = await mkCustomer('Owner Two');
    const { view } = await mkVehicle({ plate: 'OWN1', customerId: c1.id });
    expect(view.currentCustomer?.id).toBe(c1.id);
    const moved = await api.call('PUT', `/vehicles/${view.id}/customer`, rec, {
      customerId: c2.id,
      version: view.version,
    });
    expect(moved.statusCode).toBe(200);
    expect(moved.json<VehicleView>().currentCustomer?.id).toBe(c2.id);
    const rows = await t.seed.query<{ customer_id: string; valid_to: Date | null }>(
      'select customer_id, valid_to from vehicle_customer where vehicle_id = $1 order by valid_from, id',
      [view.id],
    );
    expect(rows.map((r) => [r.customer_id, r.valid_to === null])).toEqual([
      [c1.id, false],
      [c2.id, true],
    ]);
  });

  it('two concurrent customer changes leave exactly one open association', async () => {
    const c1 = await mkCustomer('Race One');
    const c2 = await mkCustomer('Race Two');
    const c3 = await mkCustomer('Race Three');
    const { view } = await mkVehicle({ plate: 'RACE1', customerId: c1.id });
    const [r1, r2] = await Promise.all([
      api.call('PUT', `/vehicles/${view.id}/customer`, rec, {
        customerId: c2.id,
        version: view.version,
      }),
      api.call('PUT', `/vehicles/${view.id}/customer`, rec, {
        customerId: c3.id,
        version: view.version,
      }),
    ]);
    expect([r1.statusCode, r2.statusCode].sort()).toEqual([200, 409]);
    const open = await t.seed.query(
      'select 1 from vehicle_customer where vehicle_id = $1 and valid_to is null',
      [view.id],
    );
    expect(open).toHaveLength(1);
  });

  it('a vehicle with a closed visit is locked against edits (409 vehicle_locked)', async () => {
    const c = await mkCustomer('Locked Owner');
    const { view } = await mkVehicle({ plate: 'LOCK1', customerId: c.id });
    await t.seed.query(
      `insert into service_visit (tenant_id, location_id, customer_id, vehicle_id, status, customer_name_snapshot, plate_snapshot, odometer_km, closed_at, result_summary)
       values ($1,$2,$3,$4,'closed','Locked Owner','LOCK1',1,now(),'Done')`,
      [a.tenantId, a.l1, c.id, view.id],
    );
    const res = await api.call('PATCH', `/vehicles/${view.id}`, rec, {
      make: 'X',
      version: view.version,
    });
    expect(res.statusCode).toBe(409);
    expect(res.json()).toEqual({ code: 'vehicle_locked' });
  });

  it('a foreign tenant vehicle or customer id is 404', async () => {
    const foreign = await mkVehicle({ plate: 'ONLYB' }, recB);
    const foreignCustomer = await mkCustomer('Only B', recB);
    expect((await api.call('GET', `/vehicles/${foreign.view.id}`, rec)).statusCode).toBe(404);
    const mine = await mkVehicle({ plate: 'MINE1' });
    const put = await api.call('PUT', `/vehicles/${mine.view.id}/customer`, rec, {
      customerId: foreignCustomer.id,
      version: mine.view.version,
    });
    expect(put.statusCode).toBe(404);
    expect((await api.call('GET', '/vehicles?q=onlyb', rec)).json<unknown[]>()).toHaveLength(0);
  });

  it('stale version is 409 and a user without vehicle.create is 403', async () => {
    const { view } = await mkVehicle({ plate: 'STALE1' });
    await api.call('PATCH', `/vehicles/${view.id}`, rec, { make: 'A', version: view.version });
    const stale = await api.call('PATCH', `/vehicles/${view.id}`, rec, {
      make: 'B',
      version: view.version,
    });
    expect(stale.json()).toEqual({ code: 'version_conflict' });
    const ro = await api.tokenAt(a.readOnly.loginName, a.l1);
    expect((await mkVehicle({ plate: 'NOPE' }, ro)).res.statusCode).toBe(403);
  });
});

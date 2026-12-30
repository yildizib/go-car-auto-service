import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { startTestApp, type TestApp } from '../support/app.js';
import { HistoryWriter } from '../../src/front-desk/history/history.writer.js';
import { PW, frontDeskClient, seedFrontDesk, type FrontDeskTenant } from './helpers.js';

interface VehicleView {
  id: string;
  plate: string;
  vin: string | null;
  version: number;
}

describe('amending a delivered vehicle', () => {
  let t: TestApp;
  let a: FrontDeskTenant;
  let b: FrontDeskTenant;
  let api: ReturnType<typeof frontDeskClient>;
  let amender: string;
  let amenderUserId: string;
  let plain: string;
  let amenderB: string;

  /** A vehicle with one closed visit (delivered) or one open visit. */
  async function vehicleWith(status: 'closed' | 'open', tenant = a) {
    const visitId = await t.seed.visit(tenant.tenantId, tenant.l1, { status });
    const [row] = await t.seed.query<{ vehicle_id: string; plate: string }>(
      `select vehicle_id, plate_snapshot as plate from service_visit where id = $1`,
      [visitId],
    );
    return { visitId, vehicleId: row!.vehicle_id, plate: row!.plate };
  }
  const amend = (id: string, body: object, token = amender) =>
    api.call('POST', `/vehicles/${id}/amendments`, token, body);

  async function userWith(tenant: FrontDeskTenant, name: string, perms: string[]) {
    const loginName = `${name}-${tenant.tenantId.slice(0, 6)}`;
    const userId = await t.seed.user(loginName, PW);
    const membershipId = await t.seed.membership(tenant.tenantId, userId, name, {
      locationIds: [tenant.l1],
    });
    const roleId = await t.seed.role(tenant.tenantId, membershipId, `${name} role`, perms);
    return { loginName, userId, roleId };
  }

  beforeAll(async () => {
    t = await startTestApp();
    api = frontDeskClient(t, 82);
    a = await seedFrontDesk(t, 'vamA');
    b = await seedFrontDesk(t, 'vamB');
    const am = await userWith(a, 'amender', ['vehicle.read', 'vehicle.amend_delivered']);
    amenderUserId = am.userId;
    amender = await api.tokenAt(am.loginName, a.l1);
    const pl = await userWith(a, 'plain', ['vehicle.read', 'vehicle.update_open']);
    plain = await api.tokenAt(pl.loginName, a.l1);
    const amB = await userWith(b, 'amender', ['vehicle.read', 'vehicle.amend_delivered']);
    amenderB = await api.tokenAt(amB.loginName, b.l1);
  });
  afterAll(async () => {
    await t?.stop();
  });

  it('corrects the plate, keeps the old value and leaves the visit snapshot alone', async () => {
    const v = await vehicleWith('closed');
    const res = await amend(v.vehicleId, {
      plate: '34 NEW 99',
      reason: 'typo at intake',
      version: 1,
    });
    expect(res.statusCode).toBe(200);
    expect(res.json<VehicleView>()).toMatchObject({
      id: v.vehicleId,
      plate: '34 NEW 99',
      version: 2,
    });

    const [am] = await t.seed.query<{
      before_data: object;
      after_data: object;
      reason: string;
      actor_user_id: string;
    }>(`select * from record_amendment where vehicle_id = $1`, [v.vehicleId]);
    expect(am).toMatchObject({
      before_data: { plate: v.plate },
      after_data: { plate: '34 NEW 99' },
      reason: 'typo at intake',
      actor_user_id: amenderUserId,
    });
    const [snap] = await t.seed.query<{ plate_snapshot: string }>(
      `select plate_snapshot from service_visit where id = $1`,
      [v.visitId],
    );
    expect(snap!.plate_snapshot).toBe(v.plate);
    const [row] = await t.seed.query<{ normalized_plate: string }>(
      `select normalized_plate from vehicle where id = $1`,
      [v.vehicleId],
    );
    expect(row!.normalized_plate).toBe('34NEW99');

    const history = await t.seed.query<{ event_code: string; event_data: Record<string, unknown> }>(
      `select event_code, event_data from record_history where subject_id = $1`,
      [v.vehicleId],
    );
    expect(history).toHaveLength(1);
    expect(history[0]).toMatchObject({
      event_code: 'vehicle.amended',
      event_data: { fields: ['plate'], reason: 'typo at intake' },
    });

    const [veh] = await t.seed.query<{ request_id: string | null }>(
      `select request_id from audit_event where subject_type = 'vehicle' and subject_id = $1
        order by occurred_at desc limit 1`,
      [v.vehicleId],
    );
    expect(veh!.request_id).not.toBeNull();
    const shared = await t.seed.query<{ subject_type: string }>(
      `select subject_type from audit_event where request_id = $1`,
      [veh!.request_id],
    );
    expect(shared.map((r) => r.subject_type)).toEqual(
      expect.arrayContaining(['vehicle', 'record_amendment']),
    );
  });

  it('refuses a vehicle with no closed visit', async () => {
    const v = await vehicleWith('open');
    const res = await amend(v.vehicleId, { plate: 'X 1', reason: 'r', version: 1 });
    expect(res.statusCode).toBe(409);
    expect(res.json()).toMatchObject({ code: 'vehicle_not_delivered' });
  });

  it('refuses an amendment that changes nothing', async () => {
    const v = await vehicleWith('closed');
    const res = await amend(v.vehicleId, { plate: v.plate, reason: 'r', version: 1 });
    expect(res.statusCode).toBe(400);
    expect(res.json()).toMatchObject({ code: 'no_change' });
  });

  it('refuses a vin used by another vehicle and a stale version', async () => {
    const first = await vehicleWith('closed');
    const second = await vehicleWith('closed');
    await t.seed.query(
      `update vehicle set vin = 'WVWZZZ1JZXW000001', normalized_vin = 'WVWZZZ1JZXW000001' where id = $1`,
      [first.vehicleId],
    );
    const taken = await amend(second.vehicleId, {
      vin: 'WVWZZZ1JZXW000001',
      reason: 'r',
      version: 1,
    });
    expect(taken.statusCode).toBe(409);
    expect(taken.json()).toMatchObject({ code: 'vin_taken' });
    const stale = await amend(second.vehicleId, { make: 'Opel', reason: 'r', version: 9 });
    expect(stale.statusCode).toBe(409);
    expect(stale.json()).toMatchObject({ code: 'version_conflict' });
  });

  it('is refused without the permission, and the denial is logged', async () => {
    const v = await vehicleWith('closed');
    const res = await amend(v.vehicleId, { plate: 'X 2', reason: 'r', version: 1 }, plain);
    expect(res.statusCode).toBe(403);
    expect(res.json()).toMatchObject({ code: 'forbidden', missing: ['vehicle.amend_delivered'] });
    const rows = await t.seed.query(
      `select 1 from audit_event where action = 'access.denied' and tenant_id = $1
          and after_data->>'route' like '%/vehicles/%/amendments'`,
      [a.tenantId],
    );
    expect(rows).toHaveLength(1);
  });

  it('follows the permission, not the role: granting the key makes it work at once', async () => {
    const user = await userWith(a, 'granted', ['vehicle.read']);
    const token = await api.tokenAt(user.loginName, a.l1);
    const v = await vehicleWith('closed');
    expect(
      (await amend(v.vehicleId, { make: 'Fiat', reason: 'r', version: 1 }, token)).statusCode,
    ).toBe(403);
    await t.seed.query(
      `insert into role_permission (tenant_id, role_id, permission_key) values ($1,$2,'vehicle.amend_delivered')`,
      [a.tenantId, user.roleId],
    );
    const ok = await amend(v.vehicleId, { make: 'Fiat', reason: 'r', version: 1 }, token);
    expect(ok.statusCode).toBe(200);
  });

  it('hides a vehicle of another tenant', async () => {
    const v = await vehicleWith('closed', b);
    const res = await amend(v.vehicleId, { plate: 'X 3', reason: 'r', version: 1 });
    expect(res.statusCode).toBe(404);
    expect(
      (await amend(v.vehicleId, { plate: 'X 3', reason: 'r', version: 1 }, amenderB)).statusCode,
    ).toBe(200);
  });

  it('leaves nothing behind when a later step fails', async () => {
    const v = await vehicleWith('closed');
    const writer = t.app.get(HistoryWriter, { strict: false });
    const spy = vi.spyOn(writer, 'record').mockRejectedValueOnce(new Error('boom'));
    const res = await amend(v.vehicleId, { plate: 'X 4', reason: 'r', version: 1 });
    spy.mockRestore();
    expect(res.statusCode).toBe(500);
    const [row] = await t.seed.query<{ plate: string; version: number }>(
      `select plate, version from vehicle where id = $1`,
      [v.vehicleId],
    );
    expect(row).toMatchObject({ plate: v.plate });
    expect(
      await t.seed.query(`select 1 from record_amendment where vehicle_id = $1`, [v.vehicleId]),
    ).toHaveLength(0);
    expect(
      await t.seed.query(`select 1 from record_history where subject_id = $1`, [v.vehicleId]),
    ).toHaveLength(0);
  });
});

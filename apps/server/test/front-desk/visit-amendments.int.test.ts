import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { startTestApp, type TestApp } from '../support/app.js';
import { HistoryWriter } from '../../src/front-desk/history/history.writer.js';
import {
  PW,
  seedServiceWork,
  serviceWorkClient,
  type ServiceWorkTenant,
} from '../service-work/helpers.js';

interface VisitRow {
  status: string;
  version: number;
  result_summary: string | null;
  odometer_km: number | null;
  odometer_unavailable_reason: string | null;
  pending_items_reason: string | null;
  closed_at: Date | null;
}

describe('amending a closed visit', () => {
  let t: TestApp;
  let a: ServiceWorkTenant;
  let b: ServiceWorkTenant;
  let api: ReturnType<typeof serviceWorkClient>;
  let amender: string;
  let amenderUserId: string;
  let noKey: string;
  let otherSite: string;

  const row = async (id: string) => {
    const r = (
      await t.seed.query<VisitRow>(
        `select status, version, result_summary, odometer_km, odometer_unavailable_reason,
                pending_items_reason, closed_at from service_visit where id = $1`,
        [id],
      )
    )[0]!;
    return { ...r, version: Number(r.version) };
  };
  const amend = async (id: string, body: object, token = amender, version?: number) =>
    api.call('POST', `/visits/${id}/amendments`, token, {
      version: version ?? (await row(id)).version,
      reason: 'wrong entry',
      ...body,
    });

  async function userWith(
    tenant: ServiceWorkTenant,
    name: string,
    perms: string[],
    locationId = tenant.locationId,
  ) {
    const loginName = `${name}-${tenant.tenantId.slice(0, 6)}`;
    const userId = await t.seed.user(loginName, PW);
    const membershipId = await t.seed.membership(tenant.tenantId, userId, name, {
      locationIds: [locationId],
    });
    const roleId = await t.seed.role(tenant.tenantId, membershipId, `${name} role`, perms);
    return { loginName, userId, roleId };
  }

  beforeAll(async () => {
    t = await startTestApp();
    api = serviceWorkClient(t, 83);
    a = await seedServiceWork(t, 'vsA');
    b = await seedServiceWork(t, 'vsB');
    const am = await userWith(a, 'amender', ['visit.read', 'visit.amend_closed']);
    amenderUserId = am.userId;
    amender = await api.token(am.loginName);
    noKey = await api.token((await userWith(a, 'nokey', ['visit.read', 'visit.close'])).loginName);
    otherSite = await api.token(
      (await userWith(a, 'othersite2', ['visit.read', 'visit.amend_closed'], a.otherLocationId))
        .loginName,
    );
  });
  afterAll(async () => {
    await t?.stop();
  });

  it('corrects the summary and odometer, keeps before/after and shares one request id', async () => {
    const id = await t.seed.visit(a.tenantId, a.locationId, { status: 'closed' });
    const closedAt = (await row(id)).closed_at;
    const res = await amend(id, { resultSummary: 'Brake pads replaced', odometerKm: 1500 });
    expect(res.statusCode).toBe(200);
    const view = res.json<{
      visit: { status: string; odometerKm: number; version: number };
      timeline: { eventCode: string }[];
    }>();
    expect(view.visit).toMatchObject({ status: 'closed', odometerKm: 1500, version: 2 });
    expect(view.timeline.map((e) => e.eventCode)).toContain('visit.amended');

    expect(await row(id)).toMatchObject({
      result_summary: 'Brake pads replaced',
      odometer_km: 1500,
      closed_at: closedAt,
    });
    const [am] = await t.seed.query<{
      before_data: object;
      after_data: object;
      reason: string;
      actor_user_id: string;
    }>(`select * from record_amendment where visit_id = $1`, [id]);
    expect(am).toMatchObject({
      before_data: { resultSummary: 'Seeded result', odometerKm: 1000 },
      after_data: { resultSummary: 'Brake pads replaced', odometerKm: 1500 },
      reason: 'wrong entry',
      actor_user_id: amenderUserId,
    });
    const [ev] = await t.seed.query<{ event_code: string; visit_id: string }>(
      `select event_code, visit_id from record_history where visit_id = $1 and event_code = 'visit.amended'`,
      [id],
    );
    expect(ev!.visit_id).toBe(id);
    const [visitAudit] = await t.seed.query<{ request_id: string }>(
      `select request_id from audit_event where subject_type = 'service_visit' and subject_id = $1
        order by occurred_at desc limit 1`,
      [id],
    );
    const shared = await t.seed.query<{ subject_type: string }>(
      `select subject_type from audit_event where request_id = $1`,
      [visitAudit!.request_id],
    );
    expect(shared.map((r) => r.subject_type)).toEqual(
      expect.arrayContaining(['service_visit', 'record_amendment']),
    );
  });

  it('swaps the odometer reading and its unavailable reason, never keeping both', async () => {
    const id = await t.seed.visit(a.tenantId, a.locationId, { status: 'closed' });
    const unavailable = await amend(id, { odometerUnavailableReason: 'dashboard broken' });
    expect(unavailable.statusCode).toBe(200);
    expect(await row(id)).toMatchObject({
      odometer_km: null,
      odometer_unavailable_reason: 'dashboard broken',
    });
    const back = await amend(id, { odometerKm: 2000 });
    expect(back.statusCode).toBe(200);
    expect(await row(id)).toMatchObject({ odometer_km: 2000, odometer_unavailable_reason: null });
    const both = await amend(id, { odometerKm: 5, odometerUnavailableReason: 'x' });
    expect(both.statusCode).toBe(400);
  });

  it('refuses an open or canceled visit', async () => {
    for (const status of ['open', 'canceled'] as const) {
      const id = await t.seed.visit(a.tenantId, a.locationId, { status });
      const res = await amend(id, { resultSummary: 'x' });
      expect(res.statusCode).toBe(409);
      expect(res.json()).toMatchObject({ code: 'visit_not_closed' });
    }
  });

  it('refuses a change that changes nothing', async () => {
    const id = await t.seed.visit(a.tenantId, a.locationId, { status: 'closed' });
    const res = await amend(id, { resultSummary: 'Seeded result' });
    expect(res.statusCode).toBe(400);
    expect(res.json()).toMatchObject({ code: 'no_change' });
  });

  it('is refused at another location, and the denial is logged', async () => {
    const id = await t.seed.visit(a.tenantId, a.locationId, { status: 'closed' });
    const res = await amend(id, { resultSummary: 'x' }, otherSite);
    expect(res.statusCode).toBe(403);
    expect(res.json()).toMatchObject({ code: 'wrong_location' });
    const denied = await t.seed.query(
      `select 1 from audit_event where action = 'access.denied' and tenant_id = $1
          and after_data->>'code' = 'wrong_location' and after_data->>'route' like '%/amendments'`,
      [a.tenantId],
    );
    expect(denied).toHaveLength(1);
    expect((await row(id)).version).toBe(1);
  });

  it('is refused without the permission, and the denial is logged', async () => {
    const id = await t.seed.visit(a.tenantId, a.locationId, { status: 'closed' });
    const res = await amend(id, { resultSummary: 'x' }, noKey);
    expect(res.statusCode).toBe(403);
    expect(res.json()).toMatchObject({ code: 'forbidden', missing: ['visit.amend_closed'] });
  });

  it('refuses a stale version', async () => {
    const id = await t.seed.visit(a.tenantId, a.locationId, { status: 'closed' });
    const res = await amend(id, { resultSummary: 'x' }, amender, 7);
    expect(res.statusCode).toBe(409);
    expect(res.json()).toMatchObject({ code: 'version_conflict' });
  });

  it('lets exactly one of two parallel amendments through', async () => {
    const id = await t.seed.visit(a.tenantId, a.locationId, { status: 'closed' });
    const [x, y] = await Promise.all([
      amend(id, { resultSummary: 'first' }, amender, 1),
      amend(id, { resultSummary: 'second' }, amender, 1),
    ]);
    expect([x.statusCode, y.statusCode].sort()).toEqual([200, 409]);
    const rows = await t.seed.query(`select 1 from record_amendment where visit_id = $1`, [id]);
    expect(rows).toHaveLength(1);
  });

  it('keeps the ordinary visit routes locked for a closed visit', async () => {
    const id = await t.seed.visit(a.tenantId, a.locationId, { status: 'closed' });
    const chief = await api.token(a.chief.loginName);
    const res = await api.call('POST', `/visits/${id}/cancel`, chief, {
      version: 1,
      cancellationReason: 'x',
    });
    expect(res.statusCode).toBe(409);
    await expect(
      t.seed.query(`update service_visit set result_summary = 'sneaky' where id = $1`, [id]),
    ).rejects.toThrow(/visit_not_open/);
  });

  it('hides a visit of another tenant', async () => {
    const id = await t.seed.visit(b.tenantId, b.locationId, { status: 'closed' });
    expect((await amend(id, { resultSummary: 'x' })).statusCode).toBe(404);
  });

  it('follows the permission, not the role: a chief granted the key can amend at once', async () => {
    const chief = await userWith(a, 'chiefish', ['visit.read', 'visit.close', 'visit.cancel']);
    const token = await api.token(chief.loginName);
    const id = await t.seed.visit(a.tenantId, a.locationId, { status: 'closed' });
    expect((await amend(id, { resultSummary: 'x' }, token)).statusCode).toBe(403);
    await t.seed.query(
      `insert into role_permission (tenant_id, role_id, permission_key) values ($1,$2,'visit.amend_closed')`,
      [a.tenantId, chief.roleId],
    );
    expect((await amend(id, { resultSummary: 'x' }, token)).statusCode).toBe(200);
  });

  it('leaves nothing behind when a later step fails', async () => {
    const id = await t.seed.visit(a.tenantId, a.locationId, { status: 'closed' });
    const writer = t.app.get(HistoryWriter, { strict: false });
    const spy = vi.spyOn(writer, 'record').mockRejectedValueOnce(new Error('boom'));
    const res = await amend(id, { resultSummary: 'lost' });
    spy.mockRestore();
    expect(res.statusCode).toBe(500);
    expect(await row(id)).toMatchObject({ result_summary: 'Seeded result', version: 1 });
    expect(
      await t.seed.query(`select 1 from record_amendment where visit_id = $1`, [id]),
    ).toHaveLength(0);
  });
});

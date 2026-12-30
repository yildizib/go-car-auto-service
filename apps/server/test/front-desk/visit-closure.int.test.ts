import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { HistoryWriter } from '../../src/front-desk/history/history.writer.js';
import { startTestApp, type TestApp } from '../support/app.js';
import {
  seedServiceWork,
  serviceWorkClient,
  type ServiceWorkTenant,
} from '../service-work/helpers.js';

interface VisitDetail {
  visit: { id: string; status: string; version: number };
  handovers: { kind: string; name: string; phone: string | null; staffName: string }[];
  timeline: { eventCode: string }[];
}

describe('visit closure', () => {
  let t: TestApp;
  let a: ServiceWorkTenant;
  let b: ServiceWorkTenant;
  let api: ReturnType<typeof serviceWorkClient>;
  let chief: string;
  let closeOnly: string;
  let reception: string;
  let tech: string;
  let otherChief: string;
  let chiefB: string;

  const openVisit = () => t.seed.visit(a.tenantId, a.locationId);
  const version = async (id: string) =>
    Number(
      (
        await t.seed.query<{ version: string | number }>(
          `select version from service_visit where id = $1`,
          [id],
        )
      )[0]!.version,
    );
  const closeBody = (v: number, over: Record<string, unknown> = {}) => ({
    version: v,
    resultSummary: 'Brakes replaced',
    pickupName: 'Ayşe Demir',
    ...over,
  });
  const close = async (id: string, over: Record<string, unknown> = {}, token = chief) =>
    api.call('POST', `/visits/${id}/close`, token, closeBody(await version(id), over));
  const cancel = async (id: string, token = chief, over: Record<string, unknown> = {}) =>
    api.call('POST', `/visits/${id}/cancel`, token, {
      version: await version(id),
      cancellationReason: 'Customer changed their mind',
      ...over,
    });
  const row = async (id: string) =>
    (
      await t.seed.query<{
        status: string;
        closed_at: Date | null;
        result_summary: string | null;
        pending_items_reason: string | null;
        cancellation_reason: string | null;
      }>(
        `select status, closed_at, result_summary, pending_items_reason, cancellation_reason from service_visit where id = $1`,
        [id],
      )
    )[0]!;
  const eventCodes = async (id: string) =>
    (
      await t.seed.query<{ event_code: string }>(
        `select event_code from record_history where visit_id = $1 and event_code like 'visit.%' order by occurred_at, id`,
        [id],
      )
    ).map((r) => r.event_code);
  const pickups = async (id: string) =>
    (
      await t.seed.query(`select 1 from visit_handover where visit_id = $1 and kind = 'pickup'`, [
        id,
      ])
    ).length;
  const withPending = async (visitId: string, opts: { voided?: boolean } = {}) => {
    const op = await t.seed.operation(a.tenantId, visitId, a.technician.membershipId);
    await t.seed.checklistItem(a.tenantId, op, a.technician.membershipId);
    if (opts.voided) {
      await t.seed.query(
        `update service_operation set voided_at = now(), voided_by_membership_id = $2 where id = $1`,
        [op, a.technician.membershipId],
      );
    }
  };

  beforeAll(async () => {
    t = await startTestApp();
    api = serviceWorkClient(t, 74);
    a = await seedServiceWork(t, 'ca');
    b = await seedServiceWork(t, 'cb');
    chief = await api.token(a.chief.loginName);
    closeOnly = await api.token(a.closeOnly.loginName);
    reception = await api.token(a.reception.loginName);
    tech = await api.token(a.technician.loginName);
    otherChief = await api.token(a.otherChief.loginName);
    chiefB = await api.token(b.chief.loginName);
  });
  afterAll(async () => {
    await t?.stop();
  });

  it('closes a visit with server time, a pickup handover and a timeline event', async () => {
    const id = await openVisit();
    const op = await t.seed.operation(a.tenantId, id, a.technician.membershipId);
    await t.seed.part(a.tenantId, op, a.technician.membershipId);
    const res = await close(id);
    expect(res.statusCode).toBe(200);
    const body = res.json<VisitDetail>();
    expect(body.visit.status).toBe('closed');
    expect(body.handovers.find((h) => h.kind === 'pickup')).toMatchObject({
      name: 'Ayşe Demir',
      phone: null,
      staffName: 'chief',
    });
    expect(body.timeline.map((e) => e.eventCode)).toContain('visit.closed');
    const r = await row(id);
    expect(r.closed_at).toBeInstanceOf(Date);
    expect(r.result_summary).toBe('Brakes replaced');
    expect(r.pending_items_reason).toBeNull();
    const [ev] = await t.seed.query<{ event_data: Record<string, number>; actor: string }>(
      `select event_data, actor_membership_id as actor from record_history where visit_id = $1 and event_code = 'visit.closed'`,
      [id],
    );
    expect(ev!.event_data).toMatchObject({ operations: 1, parts: 1, pendingItems: 0 });
    expect(ev!.actor).toBe(a.chief.membershipId);
    const audit = await t.seed.query(
      `select 1 from audit_event where subject_type = 'service_visit' and subject_id = $1`,
      [id],
    );
    expect(audit.length).toBeGreaterThan(0);
  });

  it('requires a reason when checklist items are pending and stores it', async () => {
    const id = await openVisit();
    await withPending(id);
    const missing = await close(id);
    expect(missing.statusCode).toBe(400);
    expect(missing.json()).toMatchObject({ code: 'pending_reason_required' });
    expect((await row(id)).status).toBe('open');
    const ok = await close(id, { pendingItemsReason: 'Waiting for parts' });
    expect(ok.statusCode).toBe(200);
    expect((await row(id)).pending_items_reason).toBe('Waiting for parts');
    expect(
      (
        await t.seed.query<{ event_data: { pendingItems: number } }>(
          `select event_data from record_history where visit_id = $1 and event_code = 'visit.closed'`,
          [id],
        )
      )[0]!.event_data.pendingItems,
    ).toBe(1);
  });

  it('ignores pending items of voided operations and drops an unneeded reason', async () => {
    const id = await openVisit();
    await withPending(id, { voided: true });
    const res = await close(id, { pendingItemsReason: 'not needed' });
    expect(res.statusCode).toBe(200);
    expect((await row(id)).pending_items_reason).toBeNull();
  });

  it('cancels a visit with a reason, without a pickup', async () => {
    const id = await openVisit();
    const res = await cancel(id);
    expect(res.statusCode).toBe(200);
    expect(res.json<VisitDetail>().visit.status).toBe('canceled');
    const r = await row(id);
    expect(r.cancellation_reason).toBe('Customer changed their mind');
    expect(r.closed_at).toBeNull();
    expect(await pickups(id)).toBe(0);
    expect(await eventCodes(id)).toEqual(['visit.canceled']);
  });

  it('rejects blank text with 400', async () => {
    const id = await openVisit();
    expect((await close(id, { resultSummary: '  ' })).statusCode).toBe(400);
    expect((await cancel(id, chief, { cancellationReason: '  ' })).statusCode).toBe(400);
    expect((await row(id)).status).toBe('open');
  });

  it('refuses a second close or cancel, and a stale version', async () => {
    const id = await openVisit();
    const stale = await version(id);
    expect((await close(id)).statusCode).toBe(200);
    for (const res of [await close(id), await cancel(id)]) {
      expect(res.statusCode).toBe(409);
      expect(res.json()).toMatchObject({ code: 'visit_not_open' });
    }
    const other = await openVisit();
    const bad = await api.call('POST', `/visits/${other}/close`, chief, closeBody(stale + 5));
    expect(bad.statusCode).toBe(409);
    expect(bad.json()).toMatchObject({ code: 'version_conflict' });
    expect((await row(other)).status).toBe('open');
  });

  it('locks operation writes after the visit is closed', async () => {
    const id = await openVisit();
    expect((await close(id)).statusCode).toBe(200);
    const res = await api.call('POST', `/visits/${id}/operations`, tech, {
      kind: 'free',
      title: 'Late',
      note: 'n',
    });
    expect(res.statusCode).toBe(409);
    expect(res.json()).toMatchObject({ code: 'visit_not_open' });
  });

  it('enforces permissions per route', async () => {
    const id = await openVisit();
    for (const token of [reception, tech]) {
      const c = await close(id, {}, token);
      expect(c.statusCode).toBe(403);
      expect(c.json()).toMatchObject({ missing: ['visit.close'] });
      expect((await cancel(id, token)).statusCode).toBe(403);
    }
    const cancelDenied = await cancel(id, closeOnly);
    expect(cancelDenied.statusCode).toBe(403);
    expect(cancelDenied.json()).toMatchObject({ missing: ['visit.cancel'] });
    expect((await row(id)).status).toBe('open');
  });

  it('requires the visit location and hides other tenants', async () => {
    const id = await openVisit();
    const wrong = await close(id, {}, otherChief);
    expect(wrong.statusCode).toBe(403);
    expect(wrong.json()).toMatchObject({ code: 'wrong_location' });
    const foreign = await api.call('POST', `/visits/${id}/close`, chiefB, closeBody(1));
    expect(foreign.statusCode).toBe(404);
    expect((await cancel(id, chiefB)).statusCode).toBe(404);
    expect((await row(id)).status).toBe('open');
  });

  it('lets exactly one of two concurrent closes win', async () => {
    const id = await openVisit();
    const v = await version(id);
    const res = await Promise.all([
      api.call('POST', `/visits/${id}/close`, chief, closeBody(v)),
      api.call('POST', `/visits/${id}/close`, chief, closeBody(v)),
    ]);
    expect(res.map((r) => r.statusCode).sort()).toEqual([200, 409]);
    expect(await pickups(id)).toBe(1);
    expect(await eventCodes(id)).toEqual(['visit.closed']);
  });

  it('lets exactly one of a concurrent close and cancel win', async () => {
    const id = await openVisit();
    const v = await version(id);
    const res = await Promise.all([
      api.call('POST', `/visits/${id}/close`, chief, closeBody(v)),
      api.call('POST', `/visits/${id}/cancel`, chief, { version: v, cancellationReason: 'x' }),
    ]);
    expect(res.map((r) => r.statusCode).sort()).toEqual([200, 409]);
    expect((await eventCodes(id)).length).toBe(1);
  });

  it('rolls back everything when the timeline write fails', async () => {
    const id = await openVisit();
    const writer = t.app.get(HistoryWriter, { strict: false });
    const spy = vi.spyOn(writer, 'record').mockRejectedValueOnce(new Error('boom'));
    const res = await close(id);
    spy.mockRestore();
    expect(res.statusCode).toBe(500);
    expect((await row(id)).status).toBe('open');
    expect(await pickups(id)).toBe(0);
    expect(await eventCodes(id)).toHaveLength(0);
  });
});

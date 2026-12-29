import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { startTestApp, type TestApp } from '../support/app.js';
import { HistoryWriter } from '../../src/front-desk/history/history.writer.js';
import { frontDeskClient, seedFrontDesk, type FrontDeskTenant } from './helpers.js';

interface Appt {
  id: string;
  locationId: string;
  scheduledAt: string;
  status: string;
  version: number;
}

describe('front desk: appointments', () => {
  let t: TestApp;
  let a: FrontDeskTenant;
  let b: FrontDeskTenant;
  let api: ReturnType<typeof frontDeskClient>;
  let atL1: string;
  let atL2: string;
  let atB: string;

  const book = async (scheduledAt: string, token = atL1, extra: object = {}) => {
    const res = await api.call('POST', '/appointments', token, { scheduledAt, ...extra });
    return { res, view: res.json<Appt>() };
  };
  const list = async (locationId: string, from: string, to: string, token = atL1) =>
    api.call('GET', `/appointments?locationId=${locationId}&from=${from}&to=${to}`, token);

  beforeAll(async () => {
    t = await startTestApp();
    api = frontDeskClient(t, 63);
    a = await seedFrontDesk(t, 'ap');
    b = await seedFrontDesk(t, 'aq');
    atL1 = await api.tokenAt(a.reception.loginName, a.l1);
    atL2 = await api.tokenAt(a.reception.loginName, a.l2);
    atB = await api.tokenAt(b.reception.loginName, b.l1);
  });
  afterAll(async () => {
    await t?.stop();
  });

  it('stores and returns the UTC instant unchanged', async () => {
    const { res, view } = await book('2027-03-28T01:30:00.000Z');
    expect(res.statusCode).toBe(201);
    expect(view.scheduledAt).toBe('2027-03-28T01:30:00.000Z');
    expect(view.locationId).toBe(a.l1);
  });

  it('lists a half-open range: from is included, to is excluded', async () => {
    const day = '2027-05-10';
    await book(`${day}T00:00:00.000Z`);
    await book(`${day}T12:00:00.000Z`);
    await book('2027-05-11T00:00:00.000Z');
    const res = await list(a.l1, `${day}T00:00:00.000Z`, '2027-05-11T00:00:00.000Z');
    const got = res.json<Appt[]>().map((x) => x.scheduledAt);
    expect(got).toEqual([`${day}T00:00:00.000Z`, `${day}T12:00:00.000Z`]);
  });

  it('rejects a range longer than 31 days', async () => {
    const res = await list(a.l1, '2027-01-01T00:00:00.000Z', '2027-02-02T00:00:00.000Z');
    expect(res.statusCode).toBe(400);
  });

  it('reads span every location of the tenant', async () => {
    const { view } = await book('2027-06-01T09:00:00.000Z', atL2);
    expect(view.locationId).toBe(a.l2);
    const res = await list(a.l2, '2027-06-01T00:00:00.000Z', '2027-06-02T00:00:00.000Z', atL1);
    expect(res.json<Appt[]>().map((x) => x.id)).toContain(view.id);
  });

  it('a write from another location is 403 wrong_location', async () => {
    const { view } = await book('2027-06-03T09:00:00.000Z');
    const patch = await api.call('PATCH', `/appointments/${view.id}`, atL2, {
      note: 'x',
      version: view.version,
    });
    expect(patch.statusCode).toBe(403);
    expect(patch.json()).toMatchObject({ code: 'wrong_location' });
    const cancel = await api.call('POST', `/appointments/${view.id}/cancel`, atL2, {
      reason: 'x',
      version: view.version,
    });
    expect(cancel.statusCode).toBe(403);
  });

  it('a canceled appointment cannot be edited and a stale version is 409', async () => {
    const { view } = await book('2027-06-04T09:00:00.000Z');
    const stale = await api.call('PATCH', `/appointments/${view.id}`, atL1, {
      note: 'one',
      version: view.version,
    });
    expect(stale.statusCode).toBe(200);
    const again = await api.call('PATCH', `/appointments/${view.id}`, atL1, {
      note: 'two',
      version: view.version,
    });
    expect(again.statusCode).toBe(409);
    expect(again.json()).toMatchObject({ code: 'version_conflict' });

    const current = stale.json<Appt>();
    const canceled = await api.call('POST', `/appointments/${view.id}/cancel`, atL1, {
      reason: 'customer called',
      version: current.version,
    });
    expect(canceled.json<Appt>().status).toBe('canceled');
    const edit = await api.call('PATCH', `/appointments/${view.id}`, atL1, {
      note: 'late',
      version: canceled.json<Appt>().version,
    });
    expect(edit.statusCode).toBe(409);
    expect(edit.json()).toMatchObject({ code: 'appointment_not_scheduled' });
  });

  it('a cancel needs a reason', async () => {
    const { view } = await book('2027-06-05T09:00:00.000Z');
    const res = await api.call('POST', `/appointments/${view.id}/cancel`, atL1, {
      reason: '  ',
      version: view.version,
    });
    expect(res.statusCode).toBe(400);
  });

  it('a foreign tenant appointment, customer or vehicle is 404', async () => {
    const foreign = await book('2027-06-06T09:00:00.000Z', atB);
    expect(
      (
        await api.call('PATCH', `/appointments/${foreign.view.id}`, atL1, {
          note: 'x',
          version: 1,
        })
      ).statusCode,
    ).toBe(404);
    const cust = await api.call('POST', '/customers', atB, {
      kind: 'person',
      displayName: 'B Cust',
    });
    const customerId = cust.json<{ customer: { id: string } }>().customer.id;
    expect((await book('2027-06-07T09:00:00.000Z', atL1, { customerId })).res.statusCode).toBe(404);
    const listed = await list(b.l1, '2027-06-06T00:00:00.000Z', '2027-06-07T00:00:00.000Z');
    expect(listed.json<Appt[]>()).toHaveLength(0);
  });

  it('writes an audit row and a history row in the same transaction', async () => {
    const { view } = await book('2027-06-08T09:00:00.000Z');
    const audit = await t.seed.query(
      `select 1 from audit_event where action = 'appointment.insert' and subject_id = $1`,
      [view.id],
    );
    const hist = await t.seed.query(`select event_code from record_history where subject_id = $1`, [
      view.id,
    ]);
    expect(audit).toHaveLength(1);
    expect(hist).toEqual([{ event_code: 'appointment.created' }]);
  });

  it('a failure after the business write leaves no appointment, audit or history row', async () => {
    const writer = t.app.get(HistoryWriter);
    const spy = vi.spyOn(writer, 'record').mockRejectedValueOnce(new Error('boom'));
    const at = '2027-07-01T09:00:00.000Z';
    const res = await api.call('POST', '/appointments', atL1, { scheduledAt: at });
    spy.mockRestore();
    expect(res.statusCode).toBe(500);
    const rows = await t.seed.query(
      `select id from appointment where tenant_id = $1 and scheduled_at = $2`,
      [a.tenantId, at],
    );
    expect(rows).toHaveLength(0);
    const audit = await t.seed.query(
      `select 1 from audit_event where action = 'appointment.insert' and tenant_id = $1 and after_data::text like $2`,
      [a.tenantId, '%2027-07-01%'],
    );
    expect(audit).toHaveLength(0);
  });

  it('a user without appointment.create is 403', async () => {
    const ro = await api.tokenAt(a.readOnly.loginName, a.l1);
    expect((await book('2027-08-01T09:00:00.000Z', ro)).res.statusCode).toBe(403);
  });
});

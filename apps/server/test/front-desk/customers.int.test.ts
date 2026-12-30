import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startTestApp, type TestApp } from '../support/app.js';
import { frontDeskClient, seedFrontDesk, type FrontDeskTenant } from './helpers.js';

interface CustomerView {
  id: string;
  displayName: string;
  version: number;
  contacts: { name: string; phone: string | null }[];
}
interface Created {
  customer: CustomerView;
  duplicates: { id: string }[];
}

describe('front desk: customers', () => {
  let t: TestApp;
  let a: FrontDeskTenant;
  let b: FrontDeskTenant;
  let api: ReturnType<typeof frontDeskClient>;
  let rec: string;

  const create = async (body: object, token = rec) => api.call('POST', '/customers', token, body);

  beforeAll(async () => {
    t = await startTestApp();
    api = frontDeskClient(t, 61);
    a = await seedFrontDesk(t, 'ca');
    b = await seedFrontDesk(t, 'cb');
    rec = await api.tokenAt(a.reception.loginName, a.l1);
  });
  afterAll(async () => {
    await t?.stop();
  });

  it('creates a person and an organization; an organization needs a primary contact', async () => {
    expect((await create({ kind: 'person', displayName: 'Ali Veli' })).statusCode).toBe(201);
    expect((await create({ kind: 'organization', displayName: 'Acme' })).statusCode).toBe(400);
    const org = await create({
      kind: 'organization',
      displayName: 'Acme Filo',
      contacts: [{ name: 'Ayse', phone: '+90 532 111 2233', isPrimary: true }],
    });
    expect(org.statusCode).toBe(201);
    expect(org.json<Created>().customer.contacts).toHaveLength(1);
  });

  it('searches with Turkish case folding', async () => {
    const made = (await create({ kind: 'person', displayName: 'İstanbul Oto' })).json<Created>();
    for (const q of ['İSTANBUL', 'istanbul', 'Istanbul', 'ıstanbul']) {
      const res = await api.call('GET', `/customers?q=${encodeURIComponent(q)}`, rec);
      const ids = res.json<{ id: string }[]>().map((r) => r.id);
      expect(ids, q).toContain(made.customer.id);
    }
  });

  it('finds a customer by phone digits regardless of format', async () => {
    const res = await api.call('GET', `/customers?q=${encodeURIComponent('0532 111 22 33')}`, rec);
    const names = res.json<{ displayName: string }[]>().map((r) => r.displayName);
    expect(names).toContain('Acme Filo');
  });

  it('returns duplicate hints for the same phone but still creates', async () => {
    const first = (
      await create({
        kind: 'person',
        displayName: 'Mehmet Kaya',
        contacts: [{ name: 'Mehmet', phone: '0555 000 11 22', isPrimary: true }],
      })
    ).json<Created>();
    const second = await create({
      kind: 'person',
      displayName: 'Mehmet K.',
      contacts: [{ name: 'M', phone: '+90 555 000 1122', isPrimary: true }],
    });
    expect(second.statusCode).toBe(201);
    expect(second.json<Created>().duplicates.map((d) => d.id)).toContain(first.customer.id);
    const sameName = await create({ kind: 'person', displayName: 'mehmet kaya' });
    expect(sameName.json<Created>().duplicates.map((d) => d.id)).toContain(first.customer.id);
  });

  it('stale version 409 version_conflict; update bumps the version', async () => {
    const c = (await create({ kind: 'person', displayName: 'Versioned' })).json<Created>().customer;
    const ok = await api.call('PATCH', `/customers/${c.id}`, rec, {
      displayName: 'Versioned 2',
      version: c.version,
    });
    expect(ok.statusCode).toBe(200);
    expect(ok.json<CustomerView>().version).toBe(c.version + 1);
    const stale = await api.call('PATCH', `/customers/${c.id}`, rec, {
      displayName: 'x',
      version: c.version,
    });
    expect(stale.statusCode).toBe(409);
    expect(stale.json()).toEqual({ code: 'version_conflict' });
  });

  it('a user without customer.create gets 403; a foreign tenant id is 404', async () => {
    const ro = await api.tokenAt(a.readOnly.loginName, a.l1);
    expect((await create({ kind: 'person', displayName: 'No' }, ro)).statusCode).toBe(403);
    const recB = await api.tokenAt(b.reception.loginName, b.l1);
    const foreign = (await create({ kind: 'person', displayName: 'Only B' }, recB)).json<Created>();
    expect((await api.call('GET', `/customers/${foreign.customer.id}`, rec)).statusCode).toBe(404);
    expect(
      (
        await api.call('PATCH', `/customers/${foreign.customer.id}`, rec, {
          displayName: 'x',
          version: 1,
        })
      ).statusCode,
    ).toBe(404);
    const search = await api.call('GET', '/customers?q=only', rec);
    expect(search.json<unknown[]>()).toHaveLength(0);
  });

  it('writes an audit event per change', async () => {
    const c = (await create({ kind: 'person', displayName: 'Audited' })).json<Created>().customer;
    const rows = await t.seed.query<{ action: string }>(
      'select action from audit_event where subject_id = $1',
      [c.id],
    );
    expect(rows.map((r) => r.action)).toEqual(['customer.insert']);
  });

  it('deactivating a customer with an open visit is 409 has_open_visit', async () => {
    const c = (await create({ kind: 'person', displayName: 'Busy' })).json<Created>().customer;
    const v = await t.seed.query<{ id: string }>(
      `insert into vehicle (tenant_id, plate, normalized_plate, search_text) values ($1,'X','X','x') returning id`,
      [a.tenantId],
    );
    await t.seed.query(
      `insert into service_visit (tenant_id, location_id, customer_id, vehicle_id, customer_name_snapshot, plate_snapshot, odometer_km)
       values ($1,$2,$3,$4,'Busy','X',1)`,
      [a.tenantId, a.l1, c.id, v[0]!.id],
    );
    const res = await api.call('PATCH', `/customers/${c.id}`, rec, {
      status: 'inactive',
      version: c.version,
    });
    expect(res.statusCode).toBe(409);
    expect(res.json()).toEqual({ code: 'has_open_visit' });
  });
});

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startTestApp, type TestApp } from '../support/app.js';
import { seedServiceWork, serviceWorkClient, type ServiceWorkTenant } from './helpers.js';

interface TenantRows {
  visitId: string;
  opId: string;
  itemId: string;
  partId: string;
}

describe('service work: operation tenant isolation', () => {
  let t: TestApp;
  let a: ServiceWorkTenant;
  let b: ServiceWorkTenant;
  let api: ReturnType<typeof serviceWorkClient>;
  let techA: string;
  let techB: string;
  let rowsA: TenantRows;
  let rowsB: TenantRows;

  const seedRows = async (tenant: ServiceWorkTenant): Promise<TenantRows> => {
    const visitId = await t.seed.visit(tenant.tenantId, tenant.locationId);
    const opId = await t.seed.operation(tenant.tenantId, visitId, tenant.technician.membershipId);
    const itemId = await t.seed.checklistItem(
      tenant.tenantId,
      opId,
      tenant.technician.membershipId,
    );
    const partId = await t.seed.part(tenant.tenantId, opId, tenant.technician.membershipId);
    return { visitId, opId, itemId, partId };
  };
  const snapshot = (tenantId: string) =>
    t.seed.query(
      `select 'op' as t, id, version, voided_at, note from service_operation where tenant_id = $1
       union all select 'item', id, version, null, status::text from operation_checklist_item where tenant_id = $1
       union all select 'part', id, version, voided_at, part_name from operation_part where tenant_id = $1
       order by 1, 2`,
      [tenantId],
    );

  beforeAll(async () => {
    t = await startTestApp();
    api = serviceWorkClient(t, 73);
    a = await seedServiceWork(t, 'xa');
    b = await seedServiceWork(t, 'xb');
    techA = await api.token(a.technician.loginName);
    techB = await api.token(b.technician.loginName);
    rowsA = await seedRows(a);
    rowsB = await seedRows(b);
  });
  afterAll(async () => {
    await t?.stop();
  });

  it('answers 404 on every route for another tenant’s ids and changes nothing', async () => {
    const before = await snapshot(b.tenantId);
    const v = rowsB.visitId;
    const base = `/visits/${v}/operations`;
    const calls = [
      api.call('GET', base, techA),
      api.call('GET', `/visits/${v}/template-suggestions`, techA),
      api.call('POST', base, techA, { kind: 'free', title: 'T', note: 'N' }),
      api.call('PATCH', `${base}/${rowsB.opId}`, techA, { version: 1, note: 'hijack' }),
      api.call('POST', `${base}/${rowsB.opId}/void`, techA, { version: 1 }),
      api.call('PATCH', `${base}/${rowsB.opId}/items/${rowsB.itemId}`, techA, {
        version: 1,
        status: 'done',
      }),
      api.call('POST', `${base}/${rowsB.opId}/parts`, techA, { partName: 'P', quantity: 1 }),
      api.call('POST', `${base}/${rowsB.opId}/parts/${rowsB.partId}/void`, techA, { version: 1 }),
    ];
    for (const res of await Promise.all(calls)) expect(res.statusCode).toBe(404);
    expect(await snapshot(b.tenantId)).toEqual(before);
  });

  it('answers 404 when A’s visit is paired with B’s operation, item or part ids', async () => {
    const before = await snapshot(b.tenantId);
    const base = `/visits/${rowsA.visitId}/operations`;
    const calls = [
      api.call('PATCH', `${base}/${rowsB.opId}`, techA, { version: 1, note: 'x' }),
      api.call('PATCH', `${base}/${rowsA.opId}/items/${rowsB.itemId}`, techA, {
        version: 1,
        status: 'done',
      }),
      api.call('POST', `${base}/${rowsA.opId}/parts/${rowsB.partId}/void`, techA, { version: 1 }),
    ];
    for (const res of await Promise.all(calls)) expect(res.statusCode).toBe(404);
    expect(await snapshot(b.tenantId)).toEqual(before);
  });

  it('never lists another tenant’s rows', async () => {
    const mine = await api.call('GET', `/visits/${rowsA.visitId}/operations`, techA);
    const body = mine.json<{
      operations: { id: string; items: { id: string }[]; parts: { id: string }[] }[];
    }>();
    expect(body.operations.map((o) => o.id)).toEqual([rowsA.opId]);
    expect(JSON.stringify(body)).not.toContain(rowsB.opId);
    expect(JSON.stringify(body)).not.toContain(rowsB.itemId);
    const theirs = await api.call('GET', `/visits/${rowsB.visitId}/operations`, techB);
    expect(theirs.json<{ operations: { id: string }[] }>().operations.map((o) => o.id)).toEqual([
      rowsB.opId,
    ]);
  });
});

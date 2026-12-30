import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startTestApp, type TestApp } from '../support/app.js';
import {
  seedServiceWork,
  serviceWorkClient,
  type ServiceWorkTenant,
} from '../service-work/helpers.js';

interface DeniedRow {
  actor_user_id: string;
  tenant_id: string;
  location_id: string | null;
  after_data: { code: string; missing?: string[]; method: string; route: string };
}

describe('access.denied audit', () => {
  let t: TestApp;
  let a: ServiceWorkTenant;
  let api: ReturnType<typeof serviceWorkClient>;

  const denied = (userLogin: string) =>
    t.seed.query<DeniedRow>(
      `select e.actor_user_id, e.tenant_id, e.location_id, e.after_data
         from audit_event e join app_user u on u.id = e.actor_user_id
        where e.action = 'access.denied' and u.login_name = $1 order by e.occurred_at`,
      [userLogin],
    );
  const version = async (id: string) =>
    Number(
      (
        await t.seed.query<{ version: number }>(`select version from service_visit where id = $1`, [
          id,
        ])
      )[0]!.version,
    );

  beforeAll(async () => {
    t = await startTestApp();
    api = serviceWorkClient(t, 80);
    a = await seedServiceWork(t, 'ad');
  });
  afterAll(async () => {
    await t?.stop();
  });

  it('records a missing permission with the actor, tenant and permission key', async () => {
    const id = await t.seed.visit(a.tenantId, a.locationId);
    const token = await api.token(a.closeOnly.loginName);
    const res = await api.call('POST', `/visits/${id}/cancel`, token, {
      version: await version(id),
      cancellationReason: 'x',
    });
    expect(res.statusCode).toBe(403);
    const rows = await denied(a.closeOnly.loginName);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.tenant_id).toBe(a.tenantId);
    expect(rows[0]!.after_data).toMatchObject({
      code: 'forbidden',
      missing: ['visit.cancel'],
      method: 'POST',
    });
    expect(rows[0]!.after_data.route).toContain('/visits/');
    expect(JSON.stringify(rows[0]!.after_data)).not.toContain('cancellationReason');
  });

  it('records a wrong location raised inside the handler transaction', async () => {
    const id = await t.seed.visit(a.tenantId, a.locationId);
    const token = await api.token(a.otherChief.loginName);
    const res = await api.call('POST', `/visits/${id}/close`, token, {
      version: await version(id),
      resultSummary: 'x',
      pickupName: 'y',
    });
    expect(res.statusCode).toBe(403);
    expect(res.json()).toMatchObject({ code: 'wrong_location' });
    const rows = await denied(a.otherChief.loginName);
    expect(rows.map((r) => r.after_data.code)).toEqual(['wrong_location']);
  });

  it('does not record business conflicts or unauthenticated calls', async () => {
    const id = await t.seed.visit(a.tenantId, a.locationId, { status: 'closed' });
    const token = await api.token(a.chief.loginName);
    const conflict = await api.call('POST', `/visits/${id}/cancel`, token, {
      version: await version(id),
      cancellationReason: 'x',
    });
    expect(conflict.statusCode).toBe(409);
    const anon = await api.call('POST', `/visits/${id}/cancel`, null, { version: 1 });
    expect(anon.statusCode).toBe(401);
    expect(await denied(a.chief.loginName)).toHaveLength(0);
  });
});

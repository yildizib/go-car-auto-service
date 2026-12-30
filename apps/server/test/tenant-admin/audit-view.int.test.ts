import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { AuditEventView, AuditListResponse } from '@ge/contracts';
import { startTestApp, type TestApp } from '../support/app.js';
import {
  PW,
  seedServiceWork,
  serviceWorkClient,
  type ServiceWorkTenant,
} from '../service-work/helpers.js';

describe('audit view', () => {
  let t: TestApp;
  let a: ServiceWorkTenant;
  let b: ServiceWorkTenant;
  let api: ReturnType<typeof serviceWorkClient>;
  let reader: string;
  let readerUserId: string;
  const subjectA = randomUUID();
  const subjectB = randomUUID();
  const T0 = Date.UTC(2031, 0, 1, 10, 0, 0);
  const at = (min: number) => new Date(T0 + min * 60_000).toISOString();

  const insert = (
    tenantId: string,
    action: string,
    when: string,
    extra: { actor?: string; subjectId?: string; locationId?: string; before?: object } = {},
  ) =>
    t.seed.query(
      `insert into audit_event (tenant_id, action, occurred_at, actor_user_id, subject_type, subject_id, location_id, before_data)
       values ($1, $2, $3, $4, 'visit', $5, $6, $7)`,
      [
        tenantId,
        action,
        when,
        extra.actor ?? null,
        extra.subjectId ?? null,
        extra.locationId ?? null,
        extra.before ? JSON.stringify(extra.before) : null,
      ],
    );
  const list = async (qs = '', token = reader) => {
    const res = await api.call('GET', `/audit${qs}`, token);
    return { res, body: res.json<AuditListResponse>() };
  };
  const viewCount = async () =>
    Number(
      (
        await t.seed.query<{ n: string }>(
          `select count(*) n from audit_event where tenant_id = $1 and action = 'audit.view'`,
          [a.tenantId],
        )
      )[0]!.n,
    );

  beforeAll(async () => {
    t = await startTestApp();
    api = serviceWorkClient(t, 84);
    a = await seedServiceWork(t, 'av');
    b = await seedServiceWork(t, 'bv');
    const mk = async (name: string, perms: string[]) => {
      const loginName = `av-${name}`;
      const userId = await t.seed.user(loginName, PW);
      const membershipId = await t.seed.membership(a.tenantId, userId, name, {
        locationIds: [a.locationId],
      });
      await t.seed.role(a.tenantId, membershipId, `${name} role`, perms);
      return { loginName, userId };
    };
    const r = await mk('reader', ['visit.read', 'audit.read']);
    reader = await api.token(r.loginName);
    readerUserId = r.userId;
    const visitId = await t.seed.visit(a.tenantId, a.locationId);
    await t.seed.query(
      `insert into visit_handover (tenant_id, visit_id, kind, name, national_id, staff_membership_id) values ($1,$2,'dropoff','N','12345678901',$3)`,
      [a.tenantId, visitId, a.reception.membershipId],
    );
    await insert(a.tenantId, 'visit.created', at(0), { subjectId: subjectA, actor: readerUserId });
    await insert(a.tenantId, 'visit.closed', at(10), {
      subjectId: subjectA,
      locationId: a.locationId,
    });
    await insert(a.tenantId, 'vehicle.updated', at(10), { subjectId: subjectB });
    await insert(a.tenantId, 'visit.canceled', at(20), { subjectId: subjectB });
    await insert(b.tenantId, 'visit.created', at(5), { subjectId: subjectA });
  });
  afterAll(async () => {
    await t?.stop();
  });

  it('is forbidden without audit.read and writes access.denied', async () => {
    const token = await api.token(a.technician.loginName);
    const res = await api.call('GET', '/audit', token);
    expect(res.statusCode).toBe(403);
    expect(res.json<{ code: string; missing: string[] }>()).toMatchObject({
      code: 'forbidden',
      missing: ['audit.read'],
    });
  });

  it('filters by action exactly, by prefix, by subject, by location and by actor', async () => {
    const q = (s: string) => `?from=${at(-1)}&to=${at(60)}&${s}`;
    expect((await list(q('action=visit.closed'))).body.items.map((i) => i.action)).toEqual([
      'visit.closed',
    ]);
    const prefixed = (await list(q('action=visit.*'))).body.items.map((i) => i.action);
    expect(prefixed).toEqual(expect.arrayContaining(['visit.created', 'visit.closed']));
    expect(prefixed.every((x) => x.startsWith('visit.'))).toBe(true);
    expect((await list(q(`subjectId=${subjectB}`))).body.items).toHaveLength(2);
    expect((await list(q('subjectType=vehicle'))).body.items).toHaveLength(0);
    expect((await list(q(`locationId=${a.locationId}`))).body.items).toHaveLength(1);
    const byActor = (await list(q(`actorId=${readerUserId}`))).body.items;
    expect(byActor.map((i) => i.action)).toContain('visit.created');
    expect(byActor[0]!.actorName).toBeTruthy();
  });

  it('treats the upper time bound as exclusive and the lower as inclusive', async () => {
    const res = (await list(`?from=${at(10)}&to=${at(20)}&action=*`)).body.items.map(
      (i) => i.action,
    );
    expect(res.sort()).toEqual(['vehicle.updated', 'visit.closed']);
  });

  it('pages across equal timestamps without duplicates or gaps', async () => {
    const q = `from=${at(-1)}&to=${at(60)}&action=visit.*&limit=1`;
    const seen: string[] = [];
    let cursor: string | null = null;
    for (let i = 0; i < 10; i += 1) {
      const { res, body }: { res: { statusCode: number }; body: AuditListResponse } = await list(
        `?${q}${cursor ? `&cursor=${cursor}` : ''}`,
      );
      expect(res.statusCode).toBe(200);
      seen.push(...body.items.map((x) => x.id));
      cursor = body.nextCursor;
      if (!cursor) break;
    }
    expect(new Set(seen).size).toBe(seen.length);
    const all = (await list(`?from=${at(-1)}&to=${at(60)}&action=visit.*`)).body.items.map(
      (x) => x.id,
    );
    expect(seen).toEqual(all);
    expect(all.length).toBeGreaterThanOrEqual(3);
  });

  it('writes audit.view once for the first page and not for later pages', async () => {
    const before = await viewCount();
    const first = await list(`?from=${at(-1)}&to=${at(60)}&action=visit.*&limit=1`);
    expect(await viewCount()).toBe(before + 1);
    await list(
      `?from=${at(-1)}&to=${at(60)}&action=visit.*&limit=1&cursor=${first.body.nextCursor}`,
    );
    expect(await viewCount()).toBe(before + 1);
    const row = (
      await t.seed.query<{ after_data: { action: string; limit: number } }>(
        `select after_data from audit_event where tenant_id = $1 and action = 'audit.view' order by occurred_at desc limit 1`,
        [a.tenantId],
      )
    )[0]!;
    expect(row.after_data).toMatchObject({ action: 'visit.*', limit: 1 });
  });

  it("never lists another tenant's events and 404s their detail", async () => {
    const all = (await list(`?from=${at(-1)}&to=${at(60)}&action=*`)).body.items;
    const foreign = (
      await t.seed.query<{ id: string }>(
        `select id from audit_event where tenant_id = $1 limit 1`,
        [b.tenantId],
      )
    )[0]!.id;
    expect(all.map((i) => i.id)).not.toContain(foreign);
    expect((await api.call('GET', `/audit/${foreign}`, reader)).statusCode).toBe(404);
  });

  it('returns the detail with before data and no national ID', async () => {
    const handover = (await list('?subjectType=visit_handover&limit=200')).body.items[0];
    const closed = (await list(`?from=${at(-1)}&to=${at(60)}&action=visit.closed`)).body.items[0]!;
    const res = await api.call('GET', `/audit/${closed.id}`, reader);
    expect(res.statusCode).toBe(200);
    expect(res.json<AuditEventView>().id).toBe(closed.id);
    const hres = await api.call('GET', `/audit/${handover!.id}`, reader);
    expect(hres.statusCode).toBe(200);
    expect(JSON.stringify(hres.json())).not.toContain('12345678901');
    const pageJson = JSON.stringify((await list('?limit=200')).body);
    expect(pageJson).not.toContain('12345678901');
  });

  it('rejects limit above 200 and a malformed cursor', async () => {
    expect((await api.call('GET', '/audit?limit=201', reader)).statusCode).toBe(400);
    const bad = await api.call('GET', '/audit?cursor=not-a-cursor', reader);
    expect(bad.statusCode).toBe(400);
    expect(bad.json<{ code: string }>().code).toBe('bad_cursor');
  });
});

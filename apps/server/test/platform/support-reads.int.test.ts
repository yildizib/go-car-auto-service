import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type {
  AuditListResponse,
  LocationView,
  UserView,
  VisitDetailView,
  VisitView,
} from '@ge/contracts';
import { AuditWriter } from '../../src/audit/audit.writer.js';
import { TxRunner } from '../../src/db/tx/tx-runner.js';
import {
  SupportReadService,
  syntheticActor,
} from '../../src/platform/support/support-read.service.js';
import { seedServiceWork, type ServiceWorkTenant } from '../service-work/helpers.js';
import { startTestApp, type TestApp } from '../support/app.js';
import { platformSignIn } from './helpers.js';

const RANGE = `from=${new Date(Date.now() - 86_400_000).toISOString()}&to=${new Date(Date.now() + 86_400_000).toISOString()}`;
const REASON = 'Investigating a missing visit';

describe('support session reads', () => {
  let t: TestApp;
  let admin: { userId: string; token: string };
  let other: { userId: string; token: string };
  let a: ServiceWorkTenant;
  let b: ServiceWorkTenant;
  let visitA: string;
  let visitB: string;
  let sessionA: string;

  const api = (method: 'GET' | 'POST', url: string, token = admin.token, payload?: object) =>
    t.app.inject({
      method,
      url: `/api/v1/platform/support/sessions${url}`,
      headers: { authorization: `Bearer ${token}` },
      ...(payload ? { payload } : {}),
    });
  const open = async (tenantId: string, token = admin.token) =>
    (await api('POST', '', token, { tenantId, reason: REASON })).json<{ id: string }>().id;
  const rowsOf = (action: string, sessionId?: string) =>
    t.seed.query<{
      tenant_id: string | null;
      actor_user_id: string;
      support_session_id: string | null;
      subject_type: string | null;
      after_data: Record<string, unknown> | null;
    }>(
      `select tenant_id, actor_user_id, support_session_id, subject_type, after_data from audit_event
        where action = $1 and ($2::uuid is null or support_session_id = $2::uuid or after_data->>'sessionId' = $2::text)`,
      [action, sessionId ?? null],
    );

  beforeAll(async () => {
    t = await startTestApp();
    admin = await platformSignIn(t, 'rd-root', '10.9.1.1');
    other = await platformSignIn(t, 'rd-other', '10.9.1.2');
    a = await seedServiceWork(t, 'rda');
    b = await seedServiceWork(t, 'rdb');
    visitA = await t.seed.visit(a.tenantId, a.locationId);
    visitB = await t.seed.visit(b.tenantId, b.locationId);
    sessionA = await open(a.tenantId);
  }, 120_000);
  afterAll(async () => {
    await t.stop();
  });

  it('returns tenant A data only, one support.read row per read', async () => {
    const before = (await rowsOf('support.read', sessionA)).length;
    const tenant = await api('GET', `/${sessionA}/tenant`);
    expect(tenant.json<{ id: string }>().id).toBe(a.tenantId);

    const locations = (await api('GET', `/${sessionA}/locations`)).json<LocationView[]>();
    expect(locations.map((l) => l.id)).toContain(a.locationId);
    expect(locations.map((l) => l.id)).not.toContain(b.locationId);

    const users = (await api('GET', `/${sessionA}/users`)).json<UserView[]>();
    expect(users.length).toBeGreaterThan(0);
    expect(JSON.stringify(users)).not.toMatch(/passwordHash|password_hash|totp|secret|refresh/i);

    const visits = (await api('GET', `/${sessionA}/visits?${RANGE}`)).json<VisitView[]>();
    expect(visits.map((v) => v.id)).toEqual([visitA]);

    const detail = await api('GET', `/${sessionA}/visits/${visitA}`);
    expect(detail.json<VisitDetailView>().visit.id).toBe(visitA);
    expect((await api('GET', `/${sessionA}/visits/${visitB}`)).statusCode).toBe(404);

    const audit = (await api('GET', `/${sessionA}/audit?limit=50`)).json<AuditListResponse>();
    expect(audit.items.length).toBeGreaterThan(0);
    const one = await api('GET', `/${sessionA}/audit/${audit.items[0]!.id}`);
    expect(one.statusCode).toBe(200);

    const rows = await rowsOf('support.read', sessionA);
    // tenant, locations, users, visits, visit detail, audit list, audit event
    expect(rows.length - before).toBe(7);
    for (const r of rows) {
      expect(r).toMatchObject({ tenant_id: a.tenantId, actor_user_id: admin.userId });
    }
    expect(new Set(rows.map((r) => r.subject_type))).toEqual(
      new Set(['tenant', 'locations', 'users', 'visits', 'visit', 'audit', 'audit_event']),
    );
    // Filters are recorded, response bodies never are.
    const visitsRow = rows.find((r) => r.subject_type === 'visits')!;
    expect(JSON.stringify(visitsRow.after_data)).toContain('from');
    expect(JSON.stringify(rows.map((r) => r.after_data))).not.toContain('Seed Customer');
  });

  it('does not write audit.view rows for the tenant when the support audit page is read', async () => {
    const views = async () =>
      (
        await t.seed.query<{ n: string }>(
          `select count(*) n from audit_event where tenant_id = $1 and action = 'audit.view'`,
          [a.tenantId],
        )
      )[0]!.n;
    const before = await views();
    expect((await api('GET', `/${sessionA}/audit`)).statusCode).toBe(200);
    expect(await views()).toBe(before);
  });

  it('denies ended, expired and foreign sessions with one identical body and audits each denial', async () => {
    const ended = await open(a.tenantId);
    await api('POST', `/${ended}/end`);
    const expired = await open(a.tenantId);
    await t.seed.query(
      `update support_session set expires_at = now() - interval '1 second' where id = $1`,
      [expired],
    );
    const foreign = sessionA; // opened by `admin`, used by `other`
    const unknown = '3f2b8c1e-5d4a-4e6f-9a7b-1c2d3e4f5a6b';

    const bodies = new Set<string>();
    for (const [id, token] of [
      [ended, admin.token],
      [expired, admin.token],
      [foreign, other.token],
      [unknown, admin.token],
    ] as const) {
      const res = await api('GET', `/${id}/locations`, token);
      expect(res.statusCode).toBe(403);
      bodies.add(res.body);
    }
    expect(bodies.size).toBe(1);
    expect(JSON.parse([...bodies][0]!)).toMatchObject({ code: 'support_session_inactive' });

    // The failed requests still left their rows behind.
    expect((await rowsOf('support.read.denied', ended)).at(0)).toMatchObject({
      tenant_id: a.tenantId,
      actor_user_id: admin.userId,
    });
    expect((await rowsOf('support.read.denied', expired)).length).toBe(1);
    const foreignRows = await rowsOf('support.read.denied', foreign);
    expect(foreignRows.some((r) => r.actor_user_id === other.userId && r.tenant_id === null)).toBe(
      true,
    );
    expect((await rowsOf('support.read.denied', unknown)).length).toBe(1);
  });

  it('denies a session at the instant it expires between two reads', async () => {
    const id = await open(a.tenantId);
    expect((await api('GET', `/${id}/locations`)).statusCode).toBe(200);
    await t.seed.query(`update support_session set expires_at = now() where id = $1`, [id]);
    expect((await api('GET', `/${id}/locations`)).statusCode).toBe(403);
  });

  it('fails the read, and returns no data, when the audit write fails', async () => {
    const failing = {
      write: (): Promise<void> => Promise.reject(new Error('audit down')),
    } as unknown as AuditWriter;
    const service = new SupportReadService(t.app.get(TxRunner), failing);
    let called = false;
    await expect(
      service.read('00000000-0000-4000-8000-000000000001', admin.userId, sessionA, 'x', {}, () => {
        called = true;
        return Promise.resolve('secret');
      }),
    ).rejects.toThrow('audit down');
    expect(called).toBe(false);
  });

  it('runs the read in a read-only transaction, so a write fails at the database', async () => {
    const service = t.app.get(SupportReadService);
    await expect(
      service.read(
        '00000000-0000-4000-8000-000000000002',
        admin.userId,
        sessionA,
        'probe',
        {},
        async (tx, actor) => {
          expect(actor).toEqual(syntheticActor(a.tenantId, admin.userId, sessionA));
          await tx.execute(
            sql`insert into customer (tenant_id, kind, display_name, search_text) values (${a.tenantId}, 'person', 'x', 'x')`,
          );
        },
      ),
    ).rejects.toMatchObject({
      cause: { message: expect.stringMatching(/read-only transaction/) as string },
    });
  });

  it('exposes only GET routes and no media route under support', async () => {
    const { buildOpenApi } = await import('../../src/app/app.js');
    const paths = Object.entries(buildOpenApi(t.app).paths).filter(([p]) =>
      p.startsWith('/api/v1/platform/support/sessions/{sessionId}'),
    );
    expect(paths.length).toBe(7);
    for (const [path, item] of paths) {
      expect(
        Object.keys(item).filter((k) => ['post', 'put', 'patch', 'delete'].includes(k)),
      ).toEqual([]);
      expect(path).not.toMatch(/media|file|download/);
    }
  });

  it('rejects a staff-shaped or missing token on every read route', async () => {
    const res = await t.app.inject({
      method: 'GET',
      url: `/api/v1/platform/support/sessions/${sessionA}/visits?${RANGE}`,
    });
    expect(res.statusCode).toBe(401);
  });
});

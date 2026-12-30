import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startTestApp, type TestApp } from '../support/app.js';
import { PW, seedServiceWork, serviceWorkClient } from '../service-work/helpers.js';
import { seedTenant, type SeededTenant } from '../tenant-admin/helpers.js';
import { platformSignIn } from './helpers.js';

interface Session {
  id: string;
  tenantId: string;
  tenantName: string;
  reason: string;
  createdAt: string;
  expiresAt: string;
  endedAt: string | null;
  state: 'active' | 'ended' | 'expired';
}

const REASON = 'Customer cannot see visits';

describe('support session lifecycle', () => {
  let t: TestApp;
  let admin: { userId: string; token: string };
  let other: { userId: string; token: string };
  let tenantA: SeededTenant;

  const call = (
    method: 'GET' | 'POST',
    url: string,
    token: string | null = admin.token,
    payload?: unknown,
  ) =>
    t.app.inject({
      method,
      url: `/api/v1/platform/support/sessions${url}`,
      ...(token ? { headers: { authorization: `Bearer ${token}` } } : {}),
      ...(payload === undefined ? {} : { payload: payload as object }),
    });
  const start = (token = admin.token, extra: object = {}) =>
    call('POST', '', token, { tenantId: tenantA.tenantId, reason: REASON, ...extra });
  const auditRows = async (action: string, subjectId?: string) =>
    await t.seed.query<{ tenant_id: string; actor_user_id: string; support_session_id: string }>(
      `select tenant_id, actor_user_id, support_session_id from audit_event
         where action = $1 and ($2::uuid is null or subject_id = $2::uuid)`,
      [action, subjectId ?? null],
    );

  beforeAll(async () => {
    t = await startTestApp();
    admin = await platformSignIn(t, 'sup-root', '10.9.0.1');
    other = await platformSignIn(t, 'sup-other', '10.9.0.2');
    tenantA = await seedTenant(t, 'sup-a');
  }, 120_000);
  afterAll(async () => {
    await t.stop();
  });

  it('starts a session, defaulting to 60 minutes, and audits it', async () => {
    const res = await start();
    expect(res.statusCode).toBe(201);
    const s = res.json<Session>();
    expect(s).toMatchObject({ tenantId: tenantA.tenantId, reason: REASON, state: 'active' });
    const minutes = (Date.parse(s.expiresAt) - Date.parse(s.createdAt)) / 60_000;
    expect(Math.round(minutes)).toBe(60);
    const rows = await auditRows('support.session.started', s.id);
    expect(rows).toEqual([
      {
        tenant_id: tenantA.tenantId,
        actor_user_id: admin.userId,
        support_session_id: s.id,
      },
    ]);
  });

  it('rejects a short reason, a bad duration and an unknown tenant', async () => {
    expect((await start(admin.token, { reason: 'short' })).statusCode).toBe(400);
    expect((await start(admin.token, { durationMinutes: 241 })).statusCode).toBe(400);
    const unknown = await start(admin.token, { tenantId: '3f2b8c1e-5d4a-4e6f-9a7b-1c2d3e4f5a6b' });
    expect(unknown.statusCode).toBe(404);
  });

  it('allows at most three active sessions per admin', async () => {
    const solo = await platformSignIn(t, 'sup-limit', '10.9.0.3');
    for (let i = 0; i < 3; i++) expect((await start(solo.token)).statusCode).toBe(201);
    const fourth = await start(solo.token);
    expect(fourth.statusCode).toBe(409);
    expect(fourth.json<{ code: string }>().code).toBe('too_many_sessions');
  });

  it('lists only the caller sessions, newest first, with state', async () => {
    const solo = await platformSignIn(t, 'sup-list', '10.9.0.4');
    const a = (await start(solo.token)).json<Session>();
    const b = (await start(solo.token)).json<Session>();
    const c = (await start(solo.token)).json<Session>();
    await t.seed.query(
      `update support_session set expires_at = now() - interval '1 minute',
      created_at = now() - interval '2 minutes' where id = $1`,
      [a.id],
    );
    await call('POST', `/${b.id}/end`, solo.token);
    const list = (await call('GET', '', solo.token)).json<Session[]>();
    expect(list.map((s) => [s.id, s.state])).toEqual([
      [c.id, 'active'],
      [b.id, 'ended'],
      [a.id, 'expired'],
    ]);
    expect((await call('GET', '', other.token)).json<Session[]>()).toEqual([]);
  });

  it('ends a session once, idempotently, and audits one end', async () => {
    const s = (await start()).json<Session>();
    const first = await call('POST', `/${s.id}/end`);
    expect(first.statusCode).toBe(200);
    expect(first.json<Session>()).toMatchObject({ id: s.id, state: 'ended' });
    const second = await call('POST', `/${s.id}/end`);
    expect(second.statusCode).toBe(200);
    expect(second.json<Session>().endedAt).toBe(first.json<Session>().endedAt);
    expect(await auditRows('support.session.ended', s.id)).toHaveLength(1);
  });

  it('answers 404 when another admin ends a session', async () => {
    const s = (await start()).json<Session>();
    expect((await call('POST', `/${s.id}/end`, other.token)).statusCode).toBe(404);
    expect((await call('GET', '')).json<Session[]>().find((x) => x.id === s.id)?.state).toBe(
      'active',
    );
  });

  it('rejects requests without a platform token', async () => {
    const staffLike = 'not-a-platform-token';
    for (const token of [null, staffLike]) {
      expect((await call('GET', '', token)).statusCode).toBe(401);
      expect((await call('POST', '', token, {})).statusCode).toBe(401);
      expect(
        (await call('POST', '/3f2b8c1e-5d4a-4e6f-9a7b-1c2d3e4f5a6b/end', token)).statusCode,
      ).toBe(401);
    }
  });

  it('shows support access to the tenant in its own audit view', async () => {
    const sw = await seedServiceWork(t, 'sup-v');
    const loginName = 'sup-v-reader';
    const userId = await t.seed.user(loginName, PW);
    const membershipId = await t.seed.membership(sw.tenantId, userId, 'Reader', {
      locationIds: [sw.locationId],
    });
    await t.seed.role(sw.tenantId, membershipId, 'Reader role', ['audit.read']);
    const api = serviceWorkClient(t, 83);
    const reader = await api.token(loginName);
    const res = await call('POST', '', admin.token, { tenantId: sw.tenantId, reason: REASON });
    const id = res.json<Session>().id;
    await call('POST', `/${id}/end`);
    const view = await api.call('GET', '/audit?action=support.*', reader);
    const items = view.json<{ items: { action: string; actorUserId: string | null }[] }>().items;
    expect(items.map((i) => i.action).sort()).toEqual([
      'support.session.ended',
      'support.session.started',
    ]);
    expect(items.every((i) => i.actorUserId === admin.userId)).toBe(true);
  });
});

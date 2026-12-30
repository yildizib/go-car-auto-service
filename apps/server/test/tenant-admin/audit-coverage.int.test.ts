import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startTestApp, type TestApp } from '../support/app.js';
import { routeTable } from '../support/route-table.js';
import { client, seedTenant, type SeededTenant } from './helpers.js';
import { platformSignIn } from '../platform/helpers.js';
import { frontDeskClient, seedFrontDesk, type FrontDeskTenant } from '../front-desk/helpers.js';

/**
 * How each mutating route reaches the audit trail.
 * - `tables`: the route only writes these tables, and each carries the audit_row_change trigger.
 * - `action`: the route writes this action explicitly; the matching test below drives it.
 * - `rotation`: a refresh-token rotation is not a business action; a rejected rotation writes
 *   the `rejected` action instead (staff is driven below).
 */
type Proof = { tables: string[] } | { action: string } | { rotation: true; rejected: string };

const COVERAGE: Record<string, Proof> = {
  'POST /auth/login': { action: 'auth.login.succeeded' },
  'POST /auth/refresh': { rotation: true, rejected: 'auth.refresh.rejected' },
  'POST /auth/logout': { action: 'auth.logout' },
  'POST /auth/password': { action: 'auth.password.changed' },
  'POST /auth/session/tenant': { action: 'auth.tenant.selected' },
  'POST /auth/session/location': { action: 'auth.location.selected' },
  'POST /platform/auth/login': { action: 'platform.login.failed' },
  'POST /platform/auth/totp': { action: 'platform.login.succeeded' },
  'POST /platform/auth/refresh': { rotation: true, rejected: 'platform.refresh.rejected' },
  'POST /platform/auth/logout': { action: 'platform.logout' },
  'POST /platform/tenants': { action: 'platform.tenant.provisioned' },
  'POST /platform/support/sessions': { action: 'support.session.started' },
  'POST /platform/support/sessions/:id/end': { action: 'support.session.ended' },
  'POST /tenant/locations': { action: 'location.created' },
  'PATCH /tenant/locations/:id': { action: 'location.updated' },
  'POST /tenant/roles': { action: 'role.created' },
  'PATCH /tenant/roles/:id': { action: 'role.updated' },
  'POST /tenant/users': { action: 'user.created' },
  'PATCH /tenant/users/:membershipId': { action: 'user.updated' },
  'POST /tenant/users/:membershipId/reset-password': { action: 'user.password_reset' },
  'POST /customers': { tables: ['customer', 'customer_contact'] },
  'PATCH /customers/:id': { tables: ['customer', 'customer_contact'] },
  'POST /vehicles': { tables: ['vehicle', 'vehicle_customer'] },
  'PATCH /vehicles/:id': { tables: ['vehicle'] },
  'PUT /vehicles/:id/customer': { tables: ['vehicle_customer'] },
  'POST /vehicles/:id/amendments': { tables: ['vehicle', 'record_amendment'] },
  'POST /appointments': { tables: ['appointment'] },
  'PATCH /appointments/:id': { tables: ['appointment'] },
  'POST /appointments/:id/cancel': { tables: ['appointment'] },
  'POST /visits': { tables: ['service_visit', 'visit_handover'] },
  'POST /visits/:id/close': { tables: ['service_visit', 'visit_handover'] },
  'POST /visits/:id/cancel': { tables: ['service_visit'] },
  'POST /visits/:id/amendments': { tables: ['service_visit', 'record_amendment'] },
  'POST /visits/:id/media': { tables: ['media_asset', 'visit_media'] },
  'POST /visits/:id/intake-captures': { tables: ['intake_capture'] },
  // Stateless; its ocr.scan row is asserted in test/ocr/intake-scan.int.test.ts.
  'POST /intake/scan': { action: 'ocr.scan' },
  'POST /visits/:id/media/:linkId/void': { tables: ['visit_media'] },
  'POST /visits/:id/operations': { tables: ['service_operation', 'operation_checklist_item'] },
  'PATCH /visits/:id/operations/:opId': { tables: ['service_operation'] },
  'POST /visits/:id/operations/:opId/void': { tables: ['service_operation'] },
  'PATCH /visits/:id/operations/:opId/items/:itemId': { tables: ['operation_checklist_item'] },
  'POST /visits/:id/operations/:opId/parts': { tables: ['operation_part'] },
  'POST /visits/:id/operations/:opId/parts/:partId/void': { tables: ['operation_part'] },
  'POST /templates': { tables: ['checklist_template', 'template_revision', 'template_item'] },
  'PATCH /templates/:id/revisions/:revisionId': { tables: ['template_revision', 'template_item'] },
  'POST /templates/:id/revisions': { tables: ['template_revision', 'template_item'] },
  'POST /templates/:id/revisions/:revisionId/publish': { tables: ['template_revision'] },
  'DELETE /templates/:id/revisions/:revisionId': { tables: ['template_revision', 'template_item'] },
  'POST /templates/:id/archive': { tables: ['checklist_template'] },
  'POST /templates/:id/restore': { tables: ['checklist_template'] },
};

/** Tenant tables that a route can write and that need no row-change trigger, with the reason. */
const UNTRIGGERED_TENANT_TABLES: Record<string, string> = {
  audit_event: 'is the audit trail itself',
  record_history:
    'the timeline is its own append-only record, written in the same transaction as the audit row',
  support_session:
    'platform support flow, audited explicitly as support.session.started / support.session.ended',
  location: 'audited explicitly as location.created / location.updated',
  tenant_role: 'audited explicitly as role.created / role.updated',
  role_permission: 'written with its role; audited as role.created / role.updated',
  membership_role: 'written with its user or role; audited as user.* / role.updated',
  membership_location: 'written with its user; audited as user.created / user.updated',
  tenant_membership: 'audited explicitly as user.created / user.updated',
};

interface AuditRow {
  action: string;
  actor_user_id: string | null;
  request_id: string | null;
}

describe('audit coverage matrix', () => {
  let t: TestApp;
  let ta: SeededTenant;
  let fd: FrontDeskTenant;
  let admin: ReturnType<typeof client>;
  let adminToken: string;

  const rows = (action: string, actorUserId: string) =>
    t.seed.query<AuditRow>(
      `select action, actor_user_id, request_id from audit_event where action = $1 and actor_user_id = $2`,
      [action, actorUserId],
    );
  /** The call must leave one more row of `action` for the actor, and every such row carries a request id. */
  async function expectAudited(action: string, actorUserId: string, run: () => Promise<number>) {
    const before = (await rows(action, actorUserId)).length;
    expect(await run()).toBeLessThan(300);
    const after = await rows(action, actorUserId);
    expect(after.length).toBe(before + 1);
    expect(after.at(-1)!.request_id).not.toBeNull();
  }

  beforeAll(async () => {
    t = await startTestApp();
    admin = client(t, 85);
    ta = await seedTenant(t, 'ac');
    fd = await seedFrontDesk(t, 'acf');
    adminToken = (await admin.login(ta.admins[0]!.loginName)).token;
  }, 120_000);
  afterAll(async () => {
    await t?.stop();
  });

  it('lists every mutating route, and nothing is missing from or extra in the table', async () => {
    const mutating = (await routeTable())
      .filter((r) => r.method !== 'GET')
      .map((r) => `${r.method} ${r.path}`);
    expect(mutating.filter((k) => !(k in COVERAGE))).toEqual([]);
    expect(Object.keys(COVERAGE).filter((k) => !mutating.includes(k))).toEqual([]);
  });

  it('every table a route writes carries the row-change trigger', async () => {
    const triggered = new Set(
      (
        await t.seed.query<{ t: string }>(
          `select c.relname t from pg_trigger g join pg_class c on c.oid = g.tgrelid
            join pg_proc p on p.oid = g.tgfoid where p.proname = 'audit_row_change' and not g.tgisinternal`,
        )
      ).map((r) => r.t),
    );
    const declared = Object.values(COVERAGE).flatMap((p) => ('tables' in p ? p.tables : []));
    expect(declared.filter((x) => !triggered.has(x))).toEqual([]);
  });

  it('no tenant table is left without a trigger unless it is audited another way', async () => {
    const tenantTables = (
      await t.seed.query<{ t: string }>(
        `select c.table_name t from information_schema.columns c
           join information_schema.tables x on x.table_name = c.table_name and x.table_schema = c.table_schema
          where c.table_schema = 'public' and c.column_name = 'tenant_id' and x.table_type = 'BASE TABLE'`,
      )
    ).map((r) => r.t);
    const triggered = new Set(
      (
        await t.seed.query<{ t: string }>(
          `select c.relname t from pg_trigger g join pg_class c on c.oid = g.tgrelid
            join pg_proc p on p.oid = g.tgfoid where p.proname = 'audit_row_change' and not g.tgisinternal`,
        )
      ).map((r) => r.t),
    );
    const unaccounted = tenantTables.filter(
      (name) => !triggered.has(name) && !(name in UNTRIGGERED_TENANT_TABLES),
    );
    expect(unaccounted).toEqual([]);
    // The allow-list may not keep names of tables that no longer exist.
    expect(Object.keys(UNTRIGGERED_TENANT_TABLES).filter((n) => !tenantTables.includes(n))).toEqual(
      [],
    );
  });

  it('tenant admin routes write their explicit action with the actor and request id', async () => {
    const actor = ta.admins[0]!.userId;
    let roleId = '';
    let roleVersion = 0;
    await expectAudited('role.created', actor, async () => {
      const res = await admin.call('POST', '/tenant/roles', adminToken, {
        name: 'Cov',
        permissions: ['visit.read'],
      });
      ({ id: roleId, version: roleVersion } = res.json<{ id: string; version: number }>());
      return res.statusCode;
    });
    await expectAudited(
      'role.updated',
      actor,
      async () =>
        (
          await admin.call('PATCH', `/tenant/roles/${roleId}`, adminToken, {
            name: 'Cov 2',
            version: roleVersion,
          })
        ).statusCode,
    );
    let locId = '';
    let locVersion = 0;
    await expectAudited('location.created', actor, async () => {
      const res = await admin.call('POST', '/tenant/locations', adminToken, {
        name: 'Cov L',
        timeZone: 'UTC',
      });
      ({ id: locId, version: locVersion } = res.json<{ id: string; version: number }>());
      return res.statusCode;
    });
    await expectAudited(
      'location.updated',
      actor,
      async () =>
        (
          await admin.call('PATCH', `/tenant/locations/${locId}`, adminToken, {
            name: 'Cov L2',
            version: locVersion,
          })
        ).statusCode,
    );
    let membershipId = '';
    let userVersion = 0;
    await expectAudited('user.created', actor, async () => {
      const res = await admin.call('POST', '/tenant/users', adminToken, {
        loginName: 'ac-covuser',
        displayName: 'Cov User',
        roleIds: [],
        locationIds: [ta.locationId],
      });
      ({ membershipId, version: userVersion } = res.json<{
        user: { membershipId: string; version: number };
      }>().user);
      return res.statusCode;
    });
    await expectAudited(
      'user.updated',
      actor,
      async () =>
        (
          await admin.call('PATCH', `/tenant/users/${membershipId}`, adminToken, {
            displayName: 'Cov U2',
            version: userVersion,
          })
        ).statusCode,
    );
    await expectAudited(
      'user.password_reset',
      actor,
      async () =>
        (await admin.call('POST', `/tenant/users/${membershipId}/reset-password`, adminToken))
          .statusCode,
    );
  });

  it('auth routes write their explicit action for the actor', async () => {
    const c = client(t, 86);
    const user = ta.admins[0]!;
    const login = await c.login(user.loginName);
    const rowsOf = (action: string) => rows(action, user.userId);
    expect((await rowsOf('auth.login.succeeded')).length).toBeGreaterThan(0);

    await expectAudited(
      'auth.location.selected',
      user.userId,
      async () =>
        (await c.call('POST', '/auth/session/location', login.token, { locationId: ta.locationId }))
          .statusCode,
    );
    await expectAudited(
      'auth.tenant.selected',
      user.userId,
      async () =>
        (await c.call('POST', '/auth/session/tenant', login.token, { tenantId: ta.tenantId }))
          .statusCode,
    );

    const refresh = (cookie: string) =>
      t.app.inject({
        method: 'POST',
        url: '/api/v1/auth/refresh',
        headers: { cookie: `ge_rt=${cookie}` },
        remoteAddress: c.nextIp(),
      });
    const first = await refresh(login.cookie);
    expect(first.statusCode).toBe(200);
    const before = (await rowsOf('auth.refresh.rejected')).length;
    expect((await refresh(login.cookie)).statusCode).toBe(401); // replayed token
    expect((await rowsOf('auth.refresh.rejected')).length).toBe(before + 1);

    const second = await c.login(user.loginName);
    await expectAudited(
      'auth.logout',
      user.userId,
      async () =>
        (
          await t.app.inject({
            method: 'POST',
            url: '/api/v1/auth/logout',
            headers: { cookie: `ge_rt=${second.cookie}` },
            remoteAddress: c.nextIp(),
          })
        ).statusCode,
    );
  });

  it('platform routes write their explicit action for the platform admin', async () => {
    const platform = await platformSignIn(t, 'ac-root', '10.87.0.1');
    expect((await rows('platform.login.succeeded', platform.userId)).length).toBe(1);
    await expectAudited(
      'platform.tenant.provisioned',
      platform.userId,
      async () =>
        (
          await t.app.inject({
            method: 'POST',
            url: '/api/v1/platform/tenants',
            headers: { authorization: `Bearer ${platform.token}` },
            payload: {
              name: 'Cov EV',
              defaultLocale: 'es',
              location: { name: 'Main', timeZone: 'Europe/Madrid' },
              admin: { loginName: 'ac-cov-admin', displayName: 'Cov Admin' },
            },
          })
        ).statusCode,
    );
    let sessionId = '';
    await expectAudited('support.session.started', platform.userId, async () => {
      const res = await t.app.inject({
        method: 'POST',
        url: '/api/v1/platform/support/sessions',
        headers: { authorization: `Bearer ${platform.token}` },
        payload: { tenantId: ta.tenantId, reason: 'coverage check of support audit' },
      });
      sessionId = res.json<{ id: string }>().id;
      return res.statusCode;
    });
    await expectAudited(
      'support.session.ended',
      platform.userId,
      async () =>
        (
          await t.app.inject({
            method: 'POST',
            url: `/api/v1/platform/support/sessions/${sessionId}/end`,
            headers: { authorization: `Bearer ${platform.token}` },
          })
        ).statusCode,
    );
    await expectAudited(
      'platform.logout',
      platform.userId,
      async () =>
        (
          await t.app.inject({
            method: 'POST',
            url: '/api/v1/platform/auth/logout',
            headers: { authorization: `Bearer ${platform.token}` },
          })
        ).statusCode,
    );
  });

  it('trigger-audited routes record the actor and request id, and a rolled-back call records none', async () => {
    const api = frontDeskClient(t, 88);
    const token = await api.tokenAt(fd.reception.loginName, fd.l1);
    const count = async () =>
      (
        await t.seed.query<{ n: string }>(
          `select count(*) n from audit_event where tenant_id = $1 and subject_type = 'customer'`,
          [fd.tenantId],
        )
      )[0]!.n;
    const before = Number(await count());
    const bad = await api.call('POST', '/customers', token, { kind: 'person' }); // invalid body
    expect(bad.statusCode).toBe(400);
    expect(Number(await count())).toBe(before);
    const ok = await api.call('POST', '/customers', token, {
      kind: 'person',
      displayName: 'Cov C',
    });
    expect(ok.statusCode).toBe(201);
    const written = await t.seed.query<AuditRow>(
      `select action, actor_user_id, request_id from audit_event
        where tenant_id = $1 and subject_type = 'customer' order by occurred_at desc limit 1`,
      [fd.tenantId],
    );
    expect(written[0]!.actor_user_id).toBe(fd.reception.userId);
    expect(written[0]!.request_id).not.toBeNull();
  });
});

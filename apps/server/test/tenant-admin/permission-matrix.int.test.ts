import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PERMISSION_KEYS } from '@ge/contracts';
import { startTestApp, type TestApp } from '../support/app.js';
import { routeTable, type RouteInfo } from '../support/route-table.js';
import {
  PW,
  seedServiceWork,
  serviceWorkClient,
  type ServiceWorkTenant,
} from '../service-work/helpers.js';

/** Routes that check "any of" several permissions inside the handler. */
const ANY_OF_IN_HANDLER = ['TemplatesController.listPublished'];
const PARAM = /:[A-Za-z]+/g;
const NIL = '00000000-0000-4000-8000-000000000000';

describe('permission matrix (every guarded route follows its permission keys only)', () => {
  let t: TestApp;
  let a: ServiceWorkTenant;
  let api: ReturnType<typeof serviceWorkClient>;
  let routes: RouteInfo[];
  const tokens = new Map<string, string>();

  async function userWith(name: string, perms: readonly string[]): Promise<string> {
    const loginName = `pm-${name}`;
    const userId = await t.seed.user(loginName, PW);
    const membershipId = await t.seed.membership(a.tenantId, userId, name, {
      locationIds: [a.locationId],
    });
    await t.seed.role(a.tenantId, membershipId, `${name} role`, [...perms]);
    return api.token(loginName);
  }

  beforeAll(async () => {
    t = await startTestApp();
    api = serviceWorkClient(t, 81);
    a = await seedServiceWork(t, 'pm');
    routes = (await routeTable()).filter(
      (r) =>
        r.permissions.length > 0 && !ANY_OF_IN_HANDLER.includes(`${r.controller}.${r.handler}`),
    );
    const sets = new Map<string, string[]>();
    for (const r of routes) sets.set([...r.permissions].sort().join('+'), r.permissions);
    let n = 0;
    for (const [key, perms] of sets) {
      tokens.set(`has:${key}`, await userWith(`has${++n}`, perms));
      tokens.set(
        `lacks:${key}`,
        await userWith(
          `lacks${n}`,
          PERMISSION_KEYS.filter((k) => k !== perms[0]),
        ),
      );
    }
  }, 240_000);
  afterAll(async () => {
    await t?.stop();
  });

  const url = (r: RouteInfo) => r.path.replace(PARAM, NIL);

  it('finds guarded routes to check', () => {
    expect(routes.length).toBeGreaterThan(30);
  });

  it('a user holding exactly the required keys is never refused as forbidden', async () => {
    for (const r of routes) {
      const token = tokens.get(`has:${[...r.permissions].sort().join('+')}`)!;
      const res = await api.call(
        r.method as 'GET',
        url(r),
        token,
        r.method === 'GET' ? undefined : {},
      );
      const body = res.body.startsWith('{') ? (res.json() as { code?: string }) : {};
      expect(
        res.statusCode === 403 && body.code === 'forbidden',
        `${r.method} ${r.path} refused a holder of ${r.permissions.join(', ')}`,
      ).toBe(false);
    }
  }, 120_000);

  it('a user lacking a required key is refused with 403 forbidden naming the key', async () => {
    for (const r of routes) {
      const token = tokens.get(`lacks:${[...r.permissions].sort().join('+')}`)!;
      const res = await api.call(
        r.method as 'GET',
        url(r),
        token,
        r.method === 'GET' ? undefined : {},
      );
      expect(res.statusCode, `${r.method} ${r.path}`).toBe(403);
      expect(res.json()).toMatchObject({ code: 'forbidden', missing: [r.permissions[0]] });
    }
  }, 120_000);

  it('granting a key to a role takes effect on the next call without a new login', async () => {
    const adminToken = await userWith('granter', ['role.manage', 'visit.read']);
    const roleRes = await api.call('GET', '/tenant/roles', adminToken);
    const role = roleRes
      .json<{ id: string; name: string; version: number }[]>()
      .find((x) => x.name === 'closeonly role')!;
    const id = await t.seed.visit(a.tenantId, a.locationId);
    const token = await api.token(a.closeOnly.loginName);
    const before = await api.call('POST', `/visits/${id}/cancel`, token, {
      version: 1,
      cancellationReason: 'x',
    });
    expect(before.statusCode).toBe(403);
    const patch = await api.call('PATCH', `/tenant/roles/${role.id}`, adminToken, {
      permissions: ['visit.read', 'visit.close', 'visit.cancel'],
      version: role.version,
    });
    expect(patch.statusCode).toBe(200);
    const after = await api.call('POST', `/visits/${id}/cancel`, token, {
      version: 1,
      cancellationReason: 'x',
    });
    expect(after.statusCode).toBe(200);
  });
});

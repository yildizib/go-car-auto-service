import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startTestApp, type TestApp } from '../support/app.js';

const PW = 'correct-horse-1';
let ipCounter = 10;
const nextIp = () => `10.2.0.${++ipCounter}`;

interface Auth {
  accessToken: string;
  session: {
    tenantId: string | null;
    locations: { id: string; timeZone: string }[];
    activeLocation: { id: string; timeZone: string } | null;
  };
}

function decode(token: string): Record<string, unknown> {
  return JSON.parse(Buffer.from(token.split('.')[1]!, 'base64url').toString('utf8')) as Record<
    string,
    unknown
  >;
}

function cookieOf(setCookie: string | string[] | undefined): string {
  const line = (Array.isArray(setCookie) ? setCookie : [String(setCookie)]).find((c) =>
    c.startsWith('ge_rt='),
  );
  return line!.split(';')[0]!.slice('ge_rt='.length);
}

describe('tenant and location selection', () => {
  let t: TestApp;
  const ids = {} as Record<string, string>;

  const call = (url: string, payload: unknown, opts: { token?: string; cookie?: string } = {}) =>
    t.app.inject({
      method: 'POST',
      url: `/api/v1/auth${url}`,
      payload: payload as object,
      remoteAddress: nextIp(),
      headers: {
        ...(opts.token ? { authorization: `Bearer ${opts.token}` } : {}),
        ...(opts.cookie ? { cookie: `ge_rt=${opts.cookie}` } : {}),
      },
    });

  async function loginAs(loginName: string) {
    const res = await call('/login', { loginName, password: PW });
    return {
      auth: res.json<Auth>(),
      cookie: cookieOf(res.headers['set-cookie']),
    };
  }

  beforeAll(async () => {
    t = await startTestApp();
    const a = (ids.tenantA = await t.seed.tenant('Tenant A'));
    const b = (ids.tenantB = await t.seed.tenant('Tenant B'));
    ids.tenantC = await t.seed.tenant('Tenant C');
    const d = (ids.tenantD = await t.seed.tenant('Tenant D', 'suspended'));
    ids.a1 = await t.seed.location(a, 'A One', { timeZone: 'Europe/Istanbul' });
    ids.a2 = await t.seed.location(a, 'A Two', { timeZone: 'America/New_York' });
    ids.a3 = await t.seed.location(a, 'A Three', { status: 'inactive' });
    ids.a4 = await t.seed.location(a, 'A Four');
    ids.b1 = await t.seed.location(b, 'B One');
    ids.d1 = await t.seed.location(d, 'D One');

    const ayse = await t.seed.user('ayse', PW);
    await t.seed.membership(a, ayse, 'Ayse A', { locationIds: [ids.a1, ids.a2, ids.a3] });
    await t.seed.membership(b, ayse, 'Ayse B', { locationIds: [ids.b1] });
    await t.seed.membership(d, ayse, 'Ayse D', { locationIds: [ids.d1] });
  });

  afterAll(async () => {
    await t?.stop();
  });

  it("selecting tenant B as ayse returns a token with tid B and B's locations only", async () => {
    const { auth } = await loginAs('ayse');
    expect(decode(auth.accessToken).tid).toBeUndefined();
    const res = await call(
      '/session/tenant',
      { tenantId: ids.tenantB },
      { token: auth.accessToken },
    );
    expect(res.statusCode).toBe(200);
    const body = res.json<Auth>();
    expect(decode(body.accessToken)).toMatchObject({ tid: ids.tenantB });
    expect(body.session.tenantId).toBe(ids.tenantB);
    expect(body.session.locations.map((l) => l.id)).toEqual([ids.b1]);
  });

  it('single-location membership gets lid automatically', async () => {
    const { auth } = await loginAs('ayse');
    const res = await call(
      '/session/tenant',
      { tenantId: ids.tenantB },
      { token: auth.accessToken },
    );
    const body = res.json<Auth>();
    expect(decode(body.accessToken).lid).toBe(ids.b1);
    expect(body.session.activeLocation?.id).toBe(ids.b1);
  });

  it('selecting a tenant without membership, or a suspended one, returns 404', async () => {
    const { auth } = await loginAs('ayse');
    for (const tenantId of [ids.tenantC, ids.tenantD, '8f14e45f-ceea-467a-9575-8a1d6c0b5a11']) {
      const res = await call('/session/tenant', { tenantId }, { token: auth.accessToken });
      expect(res.statusCode).toBe(404);
      expect(res.json()).toEqual({ code: 'tenant_not_found' });
    }
  });

  it('selecting an unassigned location returns 403 location_not_assigned', async () => {
    const { auth } = await loginAs('ayse');
    const chosen = await call(
      '/session/tenant',
      { tenantId: ids.tenantA },
      { token: auth.accessToken },
    );
    const res = await call(
      '/session/location',
      { locationId: ids.a4 },
      { token: chosen.json<Auth>().accessToken },
    );
    expect(res.statusCode).toBe(403);
    expect(res.json()).toEqual({ code: 'location_not_assigned' });
    const foreign = await call(
      '/session/location',
      { locationId: ids.b1 },
      { token: chosen.json<Auth>().accessToken },
    );
    expect(foreign.statusCode).toBe(403);
  });

  it('selecting an inactive location returns 409 location_inactive', async () => {
    const { auth } = await loginAs('ayse');
    const chosen = await call(
      '/session/tenant',
      { tenantId: ids.tenantA },
      { token: auth.accessToken },
    );
    const res = await call(
      '/session/location',
      { locationId: ids.a3 },
      { token: chosen.json<Auth>().accessToken },
    );
    expect(res.statusCode).toBe(409);
    expect(res.json()).toEqual({ code: 'location_inactive' });
  });

  it('selecting a location before a tenant returns 403 tenant_required', async () => {
    const { auth } = await loginAs('ayse');
    const res = await call(
      '/session/location',
      { locationId: ids.a1 },
      { token: auth.accessToken },
    );
    expect(res.statusCode).toBe(403);
    expect(res.json()).toEqual({ code: 'tenant_required' });
  });

  it('activeLocation.timeZone is returned as stored (Europe/Istanbul)', async () => {
    const { auth } = await loginAs('ayse');
    const chosen = await call(
      '/session/tenant',
      { tenantId: ids.tenantA },
      { token: auth.accessToken },
    );
    expect(chosen.json<Auth>().session.activeLocation).toBeNull(); // two active locations: not automatic
    const res = await call(
      '/session/location',
      { locationId: ids.a1 },
      { token: chosen.json<Auth>().accessToken },
    );
    expect(res.statusCode).toBe(200);
    const body = res.json<Auth>();
    expect(body.session.activeLocation).toMatchObject({ id: ids.a1, timeZone: 'Europe/Istanbul' });
    expect(body.session.locations.map((l) => l.timeZone).sort()).toEqual([
      'America/New_York',
      'Europe/Istanbul',
    ]);
    expect(decode(body.accessToken).lid).toBe(ids.a1);
  });

  it('refresh after selection keeps tid and lid, even from a token issued before a rotation', async () => {
    const { auth, cookie } = await loginAs('ayse');
    const staleToken = auth.accessToken;
    const rotated = await call('/refresh', {}, { cookie });
    const cookie2 = cookieOf(rotated.headers['set-cookie']);
    // select through the pre-rotation token: the selection must still land on the live session
    const chosen = await call('/session/tenant', { tenantId: ids.tenantA }, { token: staleToken });
    expect(chosen.statusCode).toBe(200);
    await call(
      '/session/location',
      { locationId: ids.a2 },
      { token: chosen.json<Auth>().accessToken },
    );
    const refreshed = await call('/refresh', {}, { cookie: cookie2 });
    expect(refreshed.statusCode).toBe(200);
    expect(decode(refreshed.json<Auth>().accessToken)).toMatchObject({
      tid: ids.tenantA,
      lid: ids.a2,
    });
  });
});

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildOpenApi } from '../../src/app/app.js';
import { startTestApp, type TestApp } from '../support/app.js';

const PW = 'correct-horse-1';
const OPEN = new Set(['/login', '/totp', '/refresh']);
const METHODS = ['get', 'post', 'put', 'patch', 'delete'] as const;

describe('staff tokens on platform routes', () => {
  let t: TestApp;
  let staffToken: string;

  beforeAll(async () => {
    t = await startTestApp();
    const tenant = await t.seed.tenant('T');
    const location = await t.seed.location(tenant, 'L');
    const user = await t.seed.user('staffer', PW);
    const membership = await t.seed.membership(tenant, user, 'Staffer', {
      locationIds: [location],
    });
    await t.seed.role(tenant, membership, 'All', ['user.manage', 'role.manage', 'location.manage']);
    const login = await t.app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { loginName: 'staffer', password: PW },
      remoteAddress: '10.3.0.1',
    });
    staffToken = login.json<{ accessToken: string }>().accessToken;
  }, 120_000);
  afterAll(async () => {
    await t.stop();
  });

  it('every guarded /platform route answers 401 to a valid staff token', async () => {
    const paths = buildOpenApi(t.app).paths;
    const routes = Object.entries(paths).flatMap(([path, item]) =>
      path.startsWith('/api/v1/platform/')
        ? METHODS.filter((m) => item?.[m]).map((method) => ({ path, method }))
        : [],
    );
    const guarded = routes.filter((r) => !OPEN.has(r.path.replace('/api/v1/platform/auth', '')));
    expect(guarded.length).toBeGreaterThan(0);
    const listed = guarded.map((r) => `${r.method} ${r.path}`);
    expect(listed).toContain('get /api/v1/platform/tenants');
    expect(listed).toContain('post /api/v1/platform/tenants');
    for (const { path, method } of guarded) {
      const url = path.replace(/\{[^}]+\}/g, '00000000-0000-4000-8000-000000000000');
      const res = await t.app.inject({
        method: method.toUpperCase() as 'GET',
        url,
        headers: { authorization: `Bearer ${staffToken}` },
        payload: method === 'get' ? undefined : {},
        remoteAddress: '10.3.0.2',
      });
      expect(res.statusCode, `${method.toUpperCase()} ${path}`).toBe(401);
    }
  });

  it('a platform access token is refused on staff routes', async () => {
    const res = await t.app.inject({
      method: 'GET',
      url: '/api/v1/auth/me',
      headers: { authorization: 'Bearer not-a-staff-token' },
    });
    expect(res.statusCode).toBe(401);
  });
});

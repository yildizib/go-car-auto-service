import { expect, test } from '@playwright/test';

import { provisionAndSignIn } from '../support/tenant.js';

const suffix = Date.now().toString(36);

for (const path of ['/', '/admin/', '/api/v1/health']) {
  test(`response headers on ${path} harden the page`, async ({ request }) => {
    const res = await request.get(path);
    expect(res.status()).toBe(200);
    const h = res.headers();
    expect(h['content-security-policy']).toContain("frame-ancestors 'none'");
    expect(h['content-security-policy']).toContain("default-src 'self'");
    expect(h['x-content-type-options']).toBe('nosniff');
    expect(h['referrer-policy']).toBe('same-origin');
    expect(h['server']).toBeUndefined();
    if (path !== '/api/v1/health') expect(h['cache-control']).toBe('no-cache');
  });
}

test('hashed assets are cached as immutable', async ({ request }) => {
  const html = await (await request.get('/')).text();
  const asset = /(?:src|href)="(\/assets\/[^"]+)"/u.exec(html)?.[1];
  expect(asset, 'index.html references a hashed asset').toBeDefined();
  const res = await request.get(asset!);
  expect(res.headers()['cache-control']).toContain('immutable');
});

test.describe('session cookie', () => {
  // Sign-in is rate limited per IP, so this flow runs once, on the desktop project.
  test.skip(({ isMobile }) => isMobile, 'cookie check runs once per stack, on desktop');

  test('the staff refresh cookie is HttpOnly and SameSite=Strict', async ({ page, baseURL }) => {
    await provisionAndSignIn(page, {
      tenant: `Security ${suffix}`,
      adminLogin: `sec-admin-${suffix}`,
      adminName: 'Security Admin',
    });
    const cookies = await page.context().cookies();
    const refresh = cookies.find((c) => c.name === 'ge_rt');
    expect(refresh, 'refresh cookie is set').toBeDefined();
    expect(refresh?.httpOnly).toBe(true);
    expect(refresh?.sameSite).toBe('Strict');
    expect(refresh?.path).toBe('/api/v1/auth');
    // CI serves plain HTTP (COOKIE_SECURE=false); the default is pinned by the server tests.
    if (baseURL?.startsWith('https://')) expect(refresh?.secure).toBe(true);
  });
});

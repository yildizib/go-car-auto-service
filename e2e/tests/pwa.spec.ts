import { expect, test } from '@playwright/test';

test.skip(({ isMobile }) => isMobile, 'PWA wiring is checked once, on desktop');

const apps = [
  { name: 'staff', path: '/', manifest: '/manifest.webmanifest', scope: '/' },
  { name: 'admin', path: '/admin/', manifest: '/admin/manifest.webmanifest', scope: '/admin/' },
];

for (const app of apps) {
  test.describe(`${app.name} PWA`, () => {
    test('serves its manifest with the right scope', async ({ request }) => {
      const res = await request.get(app.manifest);
      expect(res.status()).toBe(200);
      expect(res.headers()['content-type']).toMatch(/manifest\+json|application\/json/);
      const body = (await res.json()) as { scope: string; start_url: string };
      expect(body.scope).toBe(app.scope);
      expect(body.start_url).toBe(app.scope);
    });

    test('registers a service worker for its scope', async ({ page }) => {
      await page.goto(app.path);
      const scope = await page.evaluate(async () => {
        const reg = await navigator.serviceWorker.ready;
        return new URL(reg.scope).pathname;
      });
      expect(scope).toBe(app.scope);
    });
  });
}

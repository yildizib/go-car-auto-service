import { expect, test } from '@playwright/test';

import { captureApp, capturePrototype, screens } from '../support/parity-capture.js';
import { accessToken, provisionAndSignIn, seedOpenVisit } from '../support/tenant.js';

const suffix = Date.now().toString(36);

// Visual parity audit (`pnpm --filter @ge/e2e test:visual`): one Tenant Admin sign-in, desktop only.
test.skip(({ isMobile }) => isMobile, 'parity screenshots are taken on desktop');

test('staff screens match the prototype layout and landmarks', async ({ page }) => {
  test.setTimeout(180_000);
  await provisionAndSignIn(page, {
    tenant: `Parity Garage ${suffix}`,
    adminLogin: `parity-admin-${suffix}`,
    adminName: 'Parity Yönetici',
  });
  const token = await accessToken(page);
  const ids = await seedOpenVisit(
    page.request,
    token,
    `Parity Test ${suffix}`,
    `34 PA ${suffix.toUpperCase().slice(-4)}`,
  );

  for (const screen of screens) {
    await capturePrototype(page, screen);
    const path = screen.appPath
      .replace('{visit}', ids.visitId)
      .replace('{customer}', ids.customerId);
    await page.goto(path);
    await expect(page.locator('main, [role="main"]').first()).toBeVisible();
    await screen.openApp?.(page);
    await captureApp(page, screen);
    for (const landmark of screen.landmarks) {
      // Enforcing: any missing landmark fails the run; soft only so every miss is listed at once.
      await expect
        .soft(
          page.getByRole(landmark.role, { name: landmark.name, exact: true }),
          `${screen.name}: ${landmark.role} "${landmark.name}"`,
        )
        .toBeVisible({ timeout: 2000 });
    }
  }

  // Responsive shell: at phone width the sidebar gives way to the bottom navigation, and back.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/visits');
  const bottom = page.getByRole('navigation', { name: 'Alt menü', exact: true });
  await expect(bottom).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Menü', exact: true })).toHaveCount(0);
  await expect(bottom.getByRole('link', { name: 'Ziyaretler' })).toHaveAttribute(
    'aria-current',
    'page',
  );
  await page.screenshot({ path: 'visual-output/parity/visits-phone-app.png', fullPage: true });
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(page.getByRole('navigation', { name: 'Menü', exact: true })).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Alt menü', exact: true })).toHaveCount(0);
});

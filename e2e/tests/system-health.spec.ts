import { resources } from '@ge/i18n';
import { expect, test } from '@playwright/test';

import { createPlatformAdmin } from '../support/stack.js';
import { totpNow } from '../support/totp.js';

const tr = resources.tr.common;

// Sign-in is rate limited per IP, so the flow runs once, on the desktop project.
test.skip(({ isMobile }) => isMobile, 'system page check runs once per stack, on desktop');

test('a platform admin sees the system health badge and three disk meters', async ({ page }) => {
  const root = createPlatformAdmin();
  await page.goto('/admin/login');
  await page.getByLabel(tr.auth.loginName).fill(root.loginName);
  await page.getByLabel(tr.auth.password, { exact: true }).fill(root.password);
  await page.getByRole('button', { name: tr.admin.login.next }).click();
  await page.getByLabel(tr.admin.login.code).fill(totpNow(root.secret));
  await page.getByRole('button', { name: tr.admin.login.signIn }).click();
  await expect(page).toHaveURL(/\/admin\/tenants$/u);

  await page.getByRole('link', { name: tr.admin.nav.system }).click();
  await expect(page.getByRole('heading', { name: tr.admin.system.title })).toBeVisible();
  await expect(page.getByTestId('system-state')).toBeVisible();
  await expect(page.getByRole('meter')).toHaveCount(3);
});

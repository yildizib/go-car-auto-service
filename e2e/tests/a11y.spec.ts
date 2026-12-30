import { resources } from '@ge/i18n';
import { expect, test, type Page } from '@playwright/test';

import { scanPage } from '../support/a11y.js';
import { createPlatformAdmin } from '../support/stack.js';
import { accessToken, provisionAndSignIn, seedOpenVisit } from '../support/tenant.js';
import { totpNow } from '../support/totp.js';

const tr = resources.tr.common;
const suffix = Date.now().toString(36);

// Sign-in is rate limited per IP; each app signs in once per project in one serial flow.
test.describe.configure({ mode: 'serial' });

async function visit(page: Page, path: string, label: string) {
  await page.goto(path);
  await expect(page.getByRole('heading').first()).toBeVisible();
  await page.waitForLoadState('networkidle');
  await scanPage(page, label);
}

test('staff app routes have no serious or critical axe violations', async ({ page }, info) => {
  test.setTimeout(180_000);
  const tag = `${info.project.name}-${suffix}`;
  const plate = `34 AX ${tag
    .toUpperCase()
    .replace(/[^A-Z0-9]/gu, '')
    .slice(-4)}`;

  await page.goto('/login');
  await expect(page.getByRole('heading').first()).toBeVisible();
  await scanPage(page, 'staff /login');
  await page.getByLabel(tr.auth.loginName).fill('nobody');
  await page.getByLabel(tr.auth.password, { exact: true }).fill('wrong-password-1');
  await page.getByRole('button', { name: tr.auth.submit }).click();
  await expect(page.getByRole('alert')).toBeVisible();
  await scanPage(page, 'staff /login (error)');

  await provisionAndSignIn(page, {
    tenant: `A11y ${tag}`,
    adminLogin: `ax-admin-${tag}`,
    adminName: 'Axe Admin',
  });
  const token = await accessToken(page);
  const seeded = await seedOpenVisit(page.request, token, `Axe ${tag}`, plate);

  const routes = [
    '/',
    '/appointments',
    '/visits',
    `/visits/${seeded.visitId}`,
    '/customers',
    `/customers/${seeded.customerId}`,
    '/intake',
    '/team',
    '/audit',
    '/change-password',
  ];
  for (const route of routes) await visit(page, route, `staff ${route}`);
});

test('admin app routes have no serious or critical axe violations', async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto('/admin/login');
  await expect(page.getByRole('heading').first()).toBeVisible();
  await scanPage(page, 'admin /login');

  const root = createPlatformAdmin();
  await page.getByLabel(tr.auth.loginName).fill(root.loginName);
  await page.getByLabel(tr.auth.password, { exact: true }).fill(root.password);
  await page.getByRole('button', { name: tr.admin.login.next }).click();
  await page.getByLabel(tr.admin.login.code).fill(totpNow(root.secret));
  await scanPage(page, 'admin /login (code step)');
  await page.getByRole('button', { name: tr.admin.login.signIn }).click();
  await expect(page).toHaveURL(/\/admin\/tenants$/u);

  for (const route of ['/admin/tenants', '/admin/provision', '/admin/support', '/admin/system']) {
    await visit(page, route, `admin ${route}`);
  }
});

for (const locale of ['tr', 'en', 'es'] as const) {
  test(`login pages in ${locale} have no serious or critical axe violations`, async ({
    page,
    baseURL,
  }) => {
    await page.context().addCookies([{ name: 'ge_lang', value: locale, url: baseURL ?? '' }]);
    await visit(page, '/login', `staff /login ${locale}`);
    await visit(page, '/admin/login', `admin /login ${locale}`);
  });
}

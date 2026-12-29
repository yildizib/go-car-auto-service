import { resources } from '@ge/i18n';
import { expect, test, type Page } from '@playwright/test';

import { createPlatformAdmin } from '../support/stack.js';
import { totpNow } from '../support/totp.js';

const tr = resources.tr.common;
const suffix = Date.now().toString(36);
const tenantAdminLogin = `e2e-admin-${suffix}`;
const technicianLogin = `e2e-tech-${suffix}`;
const newPassword = 'Changed-Pass-2026!';

// Sign-in is rate limited per IP, so the flow runs once, serially, on the desktop project.
test.describe.configure({ mode: 'serial' });
test.beforeEach((_fixtures, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'identity flow runs once per stack');
});

const state = { adminTemp: '', techTemp: '', adminToken: '' };

async function staffSignIn(page: Page, login: string, password: string) {
  await page.goto('/login');
  await page.getByLabel(tr.auth.loginName).fill(login);
  await page.getByLabel(tr.auth.password, { exact: true }).fill(password);
  await page.getByRole('button', { name: tr.auth.submit }).click();
}

async function changePassword(page: Page, current: string) {
  await page.getByLabel(tr.auth.changePassword.current).fill(current);
  await page.getByLabel(tr.auth.changePassword.new, { exact: true }).fill(newPassword);
  await page.getByLabel(tr.auth.changePassword.confirm).fill(newPassword);
  await page.getByRole('button', { name: tr.auth.changePassword.submit }).click();
}

test('platform admin signs in with TOTP and provisions a tenant', async ({ page }) => {
  const root = createPlatformAdmin();
  await page.goto('/admin/login');
  await page.getByLabel(tr.auth.loginName).fill(root.loginName);
  await page.getByLabel(tr.auth.password, { exact: true }).fill(root.password);
  await page.getByRole('button', { name: tr.admin.login.next }).click();
  await page.getByLabel(tr.admin.login.code).fill(totpNow(root.secret));
  await page.getByRole('button', { name: tr.admin.login.signIn }).click();
  await expect(page).toHaveURL(/\/admin\/tenants$/u);

  await page.goto('/admin/provision');
  await page.getByLabel(tr.admin.provision.name).fill(`E2E Garage ${suffix}`);
  await page.getByLabel(tr.admin.provision.locationName).fill('Merkez');
  await page.getByLabel(tr.admin.provision.adminLogin).fill(tenantAdminLogin);
  await page.getByLabel(tr.admin.provision.adminName).fill('E2E Yönetici');
  await page.getByRole('button', { name: tr.admin.provision.submit }).click();

  const card = page.locator('code');
  await expect(card).toBeVisible();
  state.adminTemp = (await card.textContent()) ?? '';
  expect(state.adminTemp.length).toBeGreaterThanOrEqual(10);
});

test('tenant admin signs in, changes password, creates a technician with two locations', async ({
  page,
}) => {
  const login = page.waitForResponse(
    (r) => r.url().endsWith('/api/v1/auth/login') && r.request().method() === 'POST',
  );
  await staffSignIn(page, tenantAdminLogin, state.adminTemp);
  expect((await login).ok()).toBe(true);
  await changePassword(page, state.adminTemp);
  await expect(page.getByRole('region', { name: 'home' })).toBeVisible();

  await page.getByRole('link', { name: tr.team.nav }).click();
  await page.getByRole('tab', { name: tr.team.tabs.locations }).click();
  await page.getByRole('button', { name: tr.team.locations.add }).click();
  await page.getByLabel(tr.team.locations.name).fill('Şube 2');
  await page.getByRole('button', { name: tr.team.save }).click();
  await expect(page.getByText('Şube 2')).toBeVisible();

  await page.getByRole('tab', { name: tr.team.tabs.roles }).click();
  await page.getByRole('button', { name: tr.team.roles.add }).click();
  await page.getByLabel(tr.team.roles.name).fill('Teknisyen');
  await page.getByRole('checkbox').first().check();
  await page.getByRole('button', { name: tr.team.save }).click();
  await expect(page.getByText('Teknisyen')).toBeVisible();

  await page.getByRole('tab', { name: tr.team.tabs.users }).click();
  await page.getByRole('button', { name: tr.team.users.add }).click();
  await page.getByLabel(tr.team.users.loginName).fill(technicianLogin);
  await page.getByLabel(tr.team.users.displayName).fill('E2E Teknisyen');
  await page.getByRole('checkbox', { name: 'Teknisyen' }).check();
  await page.getByRole('checkbox', { name: 'Merkez' }).check();
  await page.getByRole('checkbox', { name: 'Şube 2' }).check();
  await page.getByRole('button', { name: tr.team.save }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByText(tr.team.tempPassword.once)).toBeVisible();
  state.techTemp = (await dialog.locator('code').textContent()) ?? '';
  expect(state.techTemp.length).toBeGreaterThanOrEqual(10);
});

test('technician signs in with temporary password, changes it, picks a location, and the header shows it', async ({
  page,
}) => {
  await staffSignIn(page, technicianLogin, state.techTemp);
  await changePassword(page, state.techTemp);
  await page.getByRole('button', { name: 'Şube 2' }).click();
  await expect(page.getByRole('banner')).toContainText('Şube 2');
});

test('technician has no team navigation', async ({ page }) => {
  await staffSignIn(page, technicianLogin, newPassword);
  await page.getByRole('button', { name: 'Merkez' }).click();
  await expect(page.getByRole('banner')).toContainText('Merkez');
  await expect(page.getByRole('link', { name: tr.team.nav })).toHaveCount(0);
});

test('staff access token is rejected by /api/v1/platform/tenants (401)', async ({ page }) => {
  const response = await page.request.post('/api/v1/auth/login', {
    data: { loginName: tenantAdminLogin, password: newPassword },
  });
  expect(response.ok()).toBe(true);
  const { accessToken } = (await response.json()) as { accessToken: string };
  const platform = await page.request.get('/api/v1/platform/tenants', {
    headers: { authorization: `Bearer ${accessToken}` },
  });
  expect(platform.status()).toBe(401);
});

test('reload keeps the session via refresh cookie and token is not in web storage', async ({
  page,
}) => {
  await staffSignIn(page, tenantAdminLogin, newPassword);
  await expect(page.getByRole('link', { name: tr.team.nav })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('link', { name: tr.team.nav })).toBeVisible();
  const stored = await page.evaluate(() =>
    JSON.stringify({ ...window.localStorage, ...window.sessionStorage }),
  );
  expect(stored).not.toMatch(/eyJ|token/iu);
});

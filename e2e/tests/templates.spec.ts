import { resources } from '@ge/i18n';
import { expect, test, type Page } from '@playwright/test';

import { createPlatformAdmin } from '../support/stack.js';
import { totpNow } from '../support/totp.js';

const tr = resources.tr.common;
const tpl = tr.templates;
const suffix = Date.now().toString(36);
const adminLogin = `tpl-admin-${suffix}`;
const newPassword = 'Changed-Pass-2026!';
const code = `E2E-SERVICE-${suffix.toUpperCase()}`;

// One serial flow on the desktop project; sign-in is rate limited per IP.
test.describe.configure({ mode: 'serial' });
test.skip(({ isMobile }) => isMobile, 'templates flow runs once per stack, on desktop');

const state = { adminTemp: '' };

async function signIn(page: Page, login: string, password: string) {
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

async function fillItem(page: Page, n: number, labels: [string, string, string]) {
  await page.getByLabel(`Madde ${n} (TR)`).fill(labels[0]);
  await page.getByLabel(`Madde ${n} (EN)`).fill(labels[1]);
  await page.getByLabel(`Madde ${n} (ES)`).fill(labels[2]);
}

// Sign-in is limited to 10 per minute per IP and the specs share one stack: this flow signs in once.
test('tenant admin creates, publishes and revises a template', async ({ page }) => {
  const root = createPlatformAdmin();
  await page.goto('/admin/login');
  await page.getByLabel(tr.auth.loginName).fill(root.loginName);
  await page.getByLabel(tr.auth.password, { exact: true }).fill(root.password);
  await page.getByRole('button', { name: tr.admin.login.next }).click();
  await page.getByLabel(tr.admin.login.code).fill(totpNow(root.secret));
  await page.getByRole('button', { name: tr.admin.login.signIn }).click();
  await expect(page).toHaveURL(/\/admin\/tenants$/u);

  await page.goto('/admin/provision');
  await page.getByLabel(tr.admin.provision.name).fill(`TPL Garage ${suffix}`);
  await page.getByLabel(tr.admin.provision.locationName).fill('Merkez');
  await page.getByLabel(tr.admin.provision.adminLogin).fill(adminLogin);
  await page.getByLabel(tr.admin.provision.adminName).fill('TPL Yönetici');
  await page.getByRole('button', { name: tr.admin.provision.submit }).click();
  const card = page.locator('code');
  await expect(card).toBeVisible();
  state.adminTemp = (await card.textContent()) ?? '';

  await page.context().clearCookies();
  await signIn(page, adminLogin, state.adminTemp);
  await changePassword(page, state.adminTemp);
  await expect(page.getByRole('heading', { name: 'Bugünün Özeti' })).toBeVisible();
  await page.getByRole('link', { name: tr.team.nav }).click();
  await manageTemplates(page);
});

async function manageTemplates(page: Page) {
  await page.getByRole('tab', { name: tr.team.tabs.templates }).click();

  await page.getByRole('button', { name: tpl.add }).click();
  await page.getByLabel(tpl.code).fill(code);
  await page.getByLabel(tpl.titleTr).fill('Periyodik bakım');
  await page.getByLabel(tpl.titleEn).fill('Periodic service');
  await page.getByLabel(tpl.titleEs).fill('Mantenimiento periódico');
  await page.getByRole('button', { name: tpl.addItem }).click();
  await fillItem(page, 1, ['Yağ değişimi', 'Oil change', 'Cambio de aceite']);
  await page.getByRole('button', { name: tpl.addItem }).click();
  await fillItem(page, 2, ['Fren kontrolü', 'Brake check', 'Revisión de frenos']);
  await page.getByRole('button', { name: tpl.saveDraft }).click();

  await page.getByRole('button', { name: `${tpl.open} ${code}` }).click();
  await page.getByRole('button', { name: tpl.publish }).click();
  await page.getByRole('dialog').getByRole('button', { name: tpl.confirm }).click();
  await expect(page.getByText(tpl.readOnly)).toBeVisible();
  await expect(page.getByRole('textbox')).toHaveCount(0);

  await page.getByRole('button', { name: tpl.newDraft }).click();
  await fillItem(page, 2, [
    'Fren ve balata kontrolü',
    'Brake and pad check',
    'Revisión de frenos y pastillas',
  ]);
  await page.getByRole('button', { name: tpl.publish }).click();
  await page.getByRole('dialog').getByRole('button', { name: tpl.confirm }).click();
  await expect(page.getByText(tpl.readOnly)).toBeVisible();
  await expect(page.getByText(/Fren ve balata kontrolü/u)).toBeVisible();
  await expect(page.getByText(tpl.revision.replace('{{n}}', '2'))).toBeVisible();
}

import { resources } from '@ge/i18n';
import { expect, test, type Page } from '@playwright/test';

import { createPlatformAdmin } from '../support/stack.js';
import { totpNow } from '../support/totp.js';

const tr = resources.tr.common;
const fd = tr.frontDesk;
const suffix = Date.now().toString(36);
const adminLogin = `fd-admin-${suffix}`;
const receptionLogin = `fd-desk-${suffix}`;
const newPassword = 'Changed-Pass-2026!';
const customerName = `Ayşe Test ${suffix}`;
const plate = `34 FD ${suffix.toUpperCase().slice(-4)}`;
const nationalId = '12345678901';

// One serial flow on the desktop project; sign-in is rate limited per IP.
test.describe.configure({ mode: 'serial' });
test.skip(({ isMobile }) => isMobile, 'front desk flow runs once per stack, on desktop');

const state = { adminTemp: '', receptionTemp: '' };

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

function localDate(offsetDays: number): string {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${mm}-${dd}`;
}

test('platform admin provisions a tenant; its admin creates a Reception user', async ({ page }) => {
  const root = createPlatformAdmin();
  await page.goto('/admin/login');
  await page.getByLabel(tr.auth.loginName).fill(root.loginName);
  await page.getByLabel(tr.auth.password, { exact: true }).fill(root.password);
  await page.getByRole('button', { name: tr.admin.login.next }).click();
  await page.getByLabel(tr.admin.login.code).fill(totpNow(root.secret));
  await page.getByRole('button', { name: tr.admin.login.signIn }).click();
  await expect(page).toHaveURL(/\/admin\/tenants$/u);

  await page.goto('/admin/provision');
  await page.getByLabel(tr.admin.provision.name).fill(`FD Garage ${suffix}`);
  await page.getByLabel(tr.admin.provision.locationName).fill('Merkez');
  await page.getByLabel(tr.admin.provision.adminLogin).fill(adminLogin);
  await page.getByLabel(tr.admin.provision.adminName).fill('FD Yönetici');
  await page.getByRole('button', { name: tr.admin.provision.submit }).click();
  const card = page.locator('code');
  await expect(card).toBeVisible();
  state.adminTemp = (await card.textContent()) ?? '';

  await page.context().clearCookies();
  await signIn(page, adminLogin, state.adminTemp);
  await changePassword(page, state.adminTemp);
  await expect(page.getByRole('heading', { name: 'Bugünün Özeti' })).toBeVisible();
  await page.getByRole('link', { name: tr.team.nav }).click();
  await page.getByRole('tab', { name: tr.team.tabs.users }).click();
  await page.getByRole('button', { name: tr.team.users.add }).click();
  await page.getByLabel(tr.team.users.loginName).fill(receptionLogin);
  await page.getByLabel(tr.team.users.displayName).fill('FD Resepsiyon');
  await page.getByRole('checkbox', { name: 'Reception' }).check();
  await page.getByRole('checkbox', { name: 'Merkez' }).check();
  await page.getByRole('button', { name: tr.team.save }).click();
  const dialog = page.getByRole('dialog');
  state.receptionTemp = (await dialog.locator('code').textContent()) ?? '';
  expect(state.receptionTemp.length).toBeGreaterThanOrEqual(10);
});

test('Reception creates a customer and a vehicle', async ({ page }) => {
  await signIn(page, receptionLogin, state.receptionTemp);
  await changePassword(page, state.receptionTemp);
  const merkez = page.getByRole('button', { name: 'Merkez' });
  if (await merkez.isVisible().catch(() => false)) await merkez.click();
  await expect(page.getByRole('heading', { name: 'Bugünün Özeti' })).toBeVisible();

  await page.getByRole('link', { name: fd.nav.customers }).click();
  await page.getByRole('button', { name: fd.customers.add }).click();
  await page.getByLabel(fd.customers.displayName).fill(customerName);
  await page.getByRole('button', { name: fd.common.save }).click();
  await page.getByRole('link', { name: fd.customers.openCreated }).click();
  await page.getByRole('button', { name: fd.customers.detail.vehicles }).click();
  await page.getByLabel(fd.vehicles.plate).fill(plate);
  await page.getByRole('button', { name: fd.common.save }).click();
  await expect(page.getByText(`${plate} eklendi.`)).toBeVisible();
});

test('Reception books tomorrow 10:00 and receives the vehicle through the wizard; history lists the visit', async ({
  page,
}) => {
  await signIn(page, receptionLogin, newPassword);
  const merkez = page.getByRole('button', { name: 'Merkez' });
  if (await merkez.isVisible().catch(() => false)) await merkez.click();

  const tomorrow = localDate(1);
  await page.getByRole('link', { name: fd.nav.appointments }).click();
  await page.getByRole('button', { name: fd.appointments.add }).click();
  const form = page.locator('form');
  await form.getByLabel(fd.appointments.date).fill(tomorrow);
  await form.getByLabel(fd.appointments.time).fill('10:00');
  await form.getByRole('button', { name: fd.common.save }).click();
  await expect(form).toHaveCount(0);
  await page.getByLabel(fd.appointments.date).fill(tomorrow);
  await expect(page.getByText(fd.appointments.status.scheduled)).toBeVisible();

  await page.getByRole('link', { name: fd.intake.receive }).click();
  await page.getByLabel(fd.customers.searchLabel).fill(customerName);
  await page.getByRole('button', { name: fd.intake.select }).click();
  await page.getByLabel(fd.customers.searchLabel).fill(plate);
  await page.getByRole('button', { name: fd.intake.select }).click();
  await page.getByLabel(fd.intake.dropoffPhone).fill('+905551112233');
  await page.getByLabel(fd.intake.nationalId).fill(nationalId);
  await page.getByLabel(fd.intake.odometerKm, { exact: true }).fill('4200');
  await page.getByRole('button', { name: fd.intake.submit }).click();

  await expect(page).toHaveURL(/\/visits\//u);
  await expect(page.getByText(plate).first()).toBeVisible();
  await page.getByRole('tab', { name: fd.visits.tabs.handover }).click();
  await expect(page.getByText(/\*{8}901/u)).toBeVisible();
  await expect(page.getByText(nationalId)).toHaveCount(0);
  await page.getByRole('tab', { name: fd.visits.tabs.timeline }).click();
  await expect(page.getByText(fd.events['visit.opened'])).toBeVisible();

  // Same session: the sign-in limit is per IP and the specs share one stack.
  await page.getByRole('link', { name: fd.nav.customers }).click();
  await page.getByLabel(fd.customers.searchLabel).fill(customerName);
  await page.getByRole('link', { name: customerName }).click();
  await expect(page.getByRole('link', { name: plate })).toBeVisible();
});

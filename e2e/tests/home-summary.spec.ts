import { resources } from '@ge/i18n';
import { expect, test, type APIRequestContext } from '@playwright/test';

import { createPlatformAdmin } from '../support/stack.js';
import { totpNow } from '../support/totp.js';

const tr = resources.tr.common;
const home = tr.frontDesk.home;
const suffix = Date.now().toString(36);
const adminLogin = `home-admin-${suffix}`;
const newPassword = 'Changed-Pass-2026!';
const plate = `34 HM ${suffix.toUpperCase().slice(-4)}`;

// Staff sign-in is rate limited per IP, so the flow signs in once on the desktop project.
test.skip(({ isMobile }) => isMobile, 'home summary flow runs once per stack, on desktop');

async function post<T>(request: APIRequestContext, token: string, path: string, data: unknown) {
  const response = await request.fetch(`/api/v1${path}`, {
    method: 'POST',
    data,
    headers: { authorization: `Bearer ${token}` },
  });
  expect(response.status(), `POST ${path}`).toBeLessThan(300);
  return (await response.json()) as T;
}

test('the home screen shows the counts and lists, and an appointment starts the intake', async ({
  page,
}) => {
  const root = createPlatformAdmin();
  await page.goto('/admin/login');
  await page.getByLabel(tr.auth.loginName).fill(root.loginName);
  await page.getByLabel(tr.auth.password, { exact: true }).fill(root.password);
  await page.getByRole('button', { name: tr.admin.login.next }).click();
  await page.getByLabel(tr.admin.login.code).fill(totpNow(root.secret));
  await page.getByRole('button', { name: tr.admin.login.signIn }).click();
  await expect(page).toHaveURL(/\/admin\/tenants$/u);

  await page.goto('/admin/provision');
  await page.getByLabel(tr.admin.provision.name).fill(`Home Garage ${suffix}`);
  await page.getByLabel(tr.admin.provision.locationName).fill('Merkez');
  await page.getByLabel(tr.admin.provision.adminLogin).fill(adminLogin);
  await page.getByLabel(tr.admin.provision.adminName).fill('Home Yönetici');
  await page.getByRole('button', { name: tr.admin.provision.submit }).click();
  const card = page.locator('code');
  await expect(card).toBeVisible();
  const temp = (await card.textContent()) ?? '';

  await page.context().clearCookies();
  await page.goto('/login');
  await page.getByLabel(tr.auth.loginName).fill(adminLogin);
  await page.getByLabel(tr.auth.password, { exact: true }).fill(temp);
  await page.getByRole('button', { name: tr.auth.submit }).click();
  await page.getByLabel(tr.auth.changePassword.current).fill(temp);
  await page.getByLabel(tr.auth.changePassword.new, { exact: true }).fill(newPassword);
  await page.getByLabel(tr.auth.changePassword.confirm).fill(newPassword);
  await page.getByRole('button', { name: tr.auth.changePassword.submit }).click();
  await expect(page.getByRole('heading', { name: home.title })).toBeVisible();
  // A fresh tenant: nothing open, nothing scheduled.
  await expect(page.getByText(home.lists.noVisits)).toBeVisible();
  await expect(page.getByText(home.lists.noAppointments)).toBeVisible();

  const refreshed = await page.request.post('/api/v1/auth/refresh');
  expect(refreshed.ok()).toBe(true);
  const { accessToken } = (await refreshed.json()) as { accessToken: string };
  const r = page.request;
  const customer = await post<{ customer: { id: string } }>(r, accessToken, '/customers', {
    kind: 'person',
    displayName: `Home Test ${suffix}`,
  });
  const vehicle = await post<{ id: string }>(r, accessToken, '/vehicles', {
    plate,
    customerId: customer.customer.id,
  });
  await post(r, accessToken, '/visits', {
    customerId: customer.customer.id,
    vehicleId: vehicle.id,
    odometerKm: 12000,
    dropoff: { name: 'Sürücü', phone: '+90 555 000 0000' },
  });
  const booked = await post<{ id: string }>(r, accessToken, '/appointments', {
    scheduledAt: new Date(Date.now() + 86_400_000).toISOString(),
    customerId: customer.customer.id,
    vehicleId: vehicle.id,
    note: 'Fren sesi',
  });

  await page.goto('/');
  const cards = page.getByTestId('home-cards');
  await expect(cards.getByText(home.cards.openHere).locator('..')).toContainText('1');
  await expect(cards.getByText(home.cards.scheduled).locator('..')).toContainText('1');
  await expect(cards.getByText(home.cards.openTenant).locator('..')).toContainText('1');
  await expect(cards.getByText(home.cards.registry).locator('..')).toContainText('1 / 1');
  await expect(page.getByText(plate).first()).toBeVisible();
  await expect(page.getByText('Fren sesi')).toBeVisible();

  await page.getByRole('link', { name: home.lists.checkIn }).click();
  await expect(page).toHaveURL(new RegExp(`/intake\\?.*appointmentId=${booked.id}`, 'u'));
});

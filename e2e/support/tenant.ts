import { resources } from '@ge/i18n';
import { expect, type APIRequestContext, type Page } from '@playwright/test';

import { createPlatformAdmin } from './stack.js';
import { totpNow } from './totp.js';

const tr = resources.tr.common;

export const NEW_PASSWORD = 'Changed-Pass-2026!';

/** Provisions a throwaway tenant through the admin PWA and signs its Tenant Admin in once. */
export async function provisionAndSignIn(
  page: Page,
  names: { tenant: string; adminLogin: string; adminName: string },
): Promise<void> {
  const root = createPlatformAdmin();
  await page.goto('/admin/login');
  await page.getByLabel(tr.auth.loginName).fill(root.loginName);
  await page.getByLabel(tr.auth.password, { exact: true }).fill(root.password);
  await page.getByRole('button', { name: tr.admin.login.next }).click();
  await page.getByLabel(tr.admin.login.code).fill(totpNow(root.secret));
  await page.getByRole('button', { name: tr.admin.login.signIn }).click();
  await expect(page).toHaveURL(/\/admin\/tenants$/u);

  await page.goto('/admin/provision');
  await page.getByLabel(tr.admin.provision.name).fill(names.tenant);
  await page.getByLabel(tr.admin.provision.locationName).fill('Merkez');
  await page.getByLabel(tr.admin.provision.adminLogin).fill(names.adminLogin);
  await page.getByLabel(tr.admin.provision.adminName).fill(names.adminName);
  await page.getByRole('button', { name: tr.admin.provision.submit }).click();
  const card = page.locator('code');
  await expect(card).toBeVisible();
  const temp = (await card.textContent()) ?? '';

  await page.context().clearCookies();
  await page.goto('/login');
  await page.getByLabel(tr.auth.loginName).fill(names.adminLogin);
  await page.getByLabel(tr.auth.password, { exact: true }).fill(temp);
  await page.getByRole('button', { name: tr.auth.submit }).click();
  await page.getByLabel(tr.auth.changePassword.current).fill(temp);
  await page.getByLabel(tr.auth.changePassword.new, { exact: true }).fill(NEW_PASSWORD);
  await page.getByLabel(tr.auth.changePassword.confirm).fill(NEW_PASSWORD);
  await page.getByRole('button', { name: tr.auth.changePassword.submit }).click();
  await expect(page.getByRole('heading', { name: 'Bugünün Özeti' })).toBeVisible();
}

/** Access token for API seeding, taken from the signed-in page's refresh cookie. */
export async function accessToken(page: Page): Promise<string> {
  const refreshed = await page.request.post('/api/v1/auth/refresh');
  expect(refreshed.ok()).toBe(true);
  return ((await refreshed.json()) as { accessToken: string }).accessToken;
}

/** POSTs JSON to the API as the signed-in user and returns the parsed body. */
export async function apiPost<T>(
  request: APIRequestContext,
  token: string,
  path: string,
  data: unknown,
): Promise<T> {
  const response = await request.post(`/api/v1${path}`, {
    data,
    headers: { authorization: `Bearer ${token}` },
  });
  expect(response.status(), `POST ${path}`).toBeLessThan(300);
  return (await response.json()) as T;
}

/** Creates a customer, a vehicle and an open visit; returns their ids. */
export async function seedOpenVisit(
  request: APIRequestContext,
  token: string,
  label: string,
  plate: string,
): Promise<{ customerId: string; vehicleId: string; visitId: string }> {
  const customer = await apiPost<{ customer: { id: string } }>(request, token, '/customers', {
    kind: 'person',
    displayName: label,
  });
  const customerId = customer.customer.id;
  const vehicle = await apiPost<{ id: string }>(request, token, '/vehicles', { plate, customerId });
  const visit = await apiPost<{ visit: { id: string } }>(request, token, '/visits', {
    customerId,
    vehicleId: vehicle.id,
    odometerKm: 6200,
    dropoff: { name: label, phone: '+905551112233' },
  });
  return { customerId, vehicleId: vehicle.id, visitId: visit.visit.id };
}

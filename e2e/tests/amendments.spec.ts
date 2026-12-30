import { resources } from '@ge/i18n';
import { expect, test } from '@playwright/test';

import { accessToken, apiPost, NEW_PASSWORD, provisionAndSignIn } from '../support/tenant.js';

const tr = resources.tr.common;
const a = tr.amendments;
const audit = tr.audit;
const suffix = Date.now().toString(36);
const adminLogin = `amend-admin-${suffix}`;
const chiefLogin = `amend-chief-${suffix}`;
const plate = `34 AM ${suffix.toUpperCase().slice(-4)}`;
const newPlate = `34 ZZ ${suffix.toUpperCase().slice(-4)}`;

// One serial flow on the desktop project; staff sign-in is rate limited per IP, so each user signs in once.
test.describe.configure({ mode: 'serial' });
test.skip(({ isMobile }) => isMobile, 'amendment flow runs once per stack, on desktop');

test('amend a closed visit and its vehicle, read the audit, grant a Chief the same rights', async ({
  page,
  browser,
}, testInfo) => {
  test.setTimeout(240_000);
  await provisionAndSignIn(page, {
    tenant: `Amend Garage ${suffix}`,
    adminLogin,
    adminName: 'Amend Yönetici',
  });
  const token = await accessToken(page);
  const customer = await apiPost<{ customer: { id: string } }>(page.request, token, '/customers', {
    kind: 'person',
    displayName: `Amend Test ${suffix}`,
  });
  const vehicle = await apiPost<{ id: string }>(page.request, token, '/vehicles', {
    plate,
    customerId: customer.customer.id,
  });
  const opened = await apiPost<{ visit: { id: string; version: number } }>(
    page.request,
    token,
    '/visits',
    {
      customerId: customer.customer.id,
      vehicleId: vehicle.id,
      odometerKm: 1200,
      dropoff: { name: 'Amend Test', phone: '+905551112233' },
    },
  );
  const visitId = opened.visit.id;
  await apiPost(page.request, token, `/visits/${visitId}/close`, {
    version: opened.visit.version,
    resultSummary: 'Bakım tamam',
    pickupName: 'Amend Test',
  });

  // A Chief-like role that may only read visits, and its user.
  await page.goto('/team');
  await page.getByRole('tab', { name: tr.team.tabs.roles }).click();
  await page.getByRole('button', { name: tr.team.roles.add }).click();
  await page.getByLabel(tr.team.roles.name).fill('Şef');
  await page.getByRole('checkbox', { name: 'visit.read' }).check();
  await page.getByRole('button', { name: tr.team.save }).click();
  await expect(page.getByText('Şef', { exact: true })).toBeVisible();
  await page.getByRole('tab', { name: tr.team.tabs.users }).click();
  await page.getByRole('button', { name: tr.team.users.add }).click();
  await page.getByLabel(tr.team.users.loginName).fill(chiefLogin);
  await page.getByLabel(tr.team.users.displayName).fill('Amend Şef');
  await page.getByRole('checkbox', { name: 'Şef' }).check();
  await page.getByRole('checkbox', { name: 'Merkez' }).check();
  await page.getByRole('button', { name: tr.team.save }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByText(tr.team.tempPassword.once)).toBeVisible();
  const chiefTemp = (await dialog.locator('code').textContent()) ?? '';

  // The Tenant Admin amends the vehicle plate, then the visit odometer; old and new values show first.
  await page.goto(`/visits/${visitId}`);
  await expect(page.getByText(plate).first()).toBeVisible();
  await page.getByRole('button', { name: a.openVehicle }).click();
  const plateField = page.getByLabel(a.fields.plate);
  await plateField.fill(newPlate);
  await expect(page.getByRole('list', { name: a.changes })).toContainText(
    `${a.fields.plate}: ${plate} → ${newPlate}`,
  );
  const submit = page.getByRole('button', { name: a.submit });
  await expect(submit).toBeDisabled();
  await page.getByLabel(a.reason).fill('Plaka yanlış yazılmış');
  await submit.click();
  await expect(page.getByRole('status').filter({ hasText: a.saved })).toBeVisible();

  await page.getByRole('button', { name: a.openVisit }).click();
  await page.getByLabel(a.fields.odometerKm, { exact: true }).fill('1500');
  await expect(page.getByRole('list', { name: a.changes })).toContainText(
    `${a.fields.odometerKm}: 1200 → 1500`,
  );
  await page.getByLabel(a.reason).fill('Kilometre yanlış okunmuş');
  await page.getByRole('button', { name: a.submit }).click();
  await expect(page.getByRole('status').filter({ hasText: a.saved })).toBeVisible();
  await page.screenshot({ path: 'visual-output/parity/visit-amend-app.png', fullPage: true });

  await page.getByRole('tab', { name: tr.frontDesk.visits.tabs.timeline }).click();
  await expect(page.getByText(tr.frontDesk.events['visit.amended'], { exact: true })).toBeVisible();

  // The audit view shows the old and new values and the reason of each amendment.
  await page.getByRole('link', { name: audit.nav }).click();
  await expect(page.getByRole('heading', { name: audit.title })).toBeVisible();
  await page.getByLabel(audit.filters.action).fill('service_visit.update');
  await page.getByRole('button', { name: audit.filters.apply }).click();
  await page
    .getByRole('button', { name: /service_visit\.update/u })
    .first()
    .click();
  const detail = page.getByRole('region', { name: audit.detail });
  await expect(detail).toContainText(/"odometer_km": 1200/u);
  await expect(detail).toContainText(/"odometer_km": 1500/u);
  await expect(detail).toContainText('Amend Yönetici');
  await page.getByLabel(audit.filters.action).fill('record_amendment.*');
  await page.getByRole('button', { name: audit.filters.apply }).click();
  await page
    .getByRole('button', { name: /record_amendment\.insert/u })
    .first()
    .click();
  await expect(detail).toContainText(/Kilometre yanlış okunmuş|Plaka yanlış yazılmış/u);
  await page.screenshot({ path: 'visual-output/parity/audit-app.png', fullPage: true });

  // The Chief has neither the actions nor the Audit item.
  const baseURL = testInfo.project.use.baseURL;
  const chiefContext = await browser.newContext(baseURL ? { baseURL } : {});
  const chief = await chiefContext.newPage();
  await chief.goto('/login');
  await chief.getByLabel(tr.auth.loginName).fill(chiefLogin);
  await chief.getByLabel(tr.auth.password, { exact: true }).fill(chiefTemp);
  await chief.getByRole('button', { name: tr.auth.submit }).click();
  await chief.getByLabel(tr.auth.changePassword.current).fill(chiefTemp);
  await chief.getByLabel(tr.auth.changePassword.new, { exact: true }).fill(NEW_PASSWORD);
  await chief.getByLabel(tr.auth.changePassword.confirm).fill(NEW_PASSWORD);
  await chief.getByRole('button', { name: tr.auth.changePassword.submit }).click();
  await expect(chief.getByRole('heading', { name: 'Bugünün Özeti' })).toBeVisible();
  await chief.goto(`/visits/${visitId}`);
  await expect(chief.getByText(/1\.500 km/u).first()).toBeVisible();
  await expect(chief.getByRole('button', { name: a.openVisit })).toHaveCount(0);
  await expect(chief.getByRole('button', { name: a.openVehicle })).toHaveCount(0);
  await expect(chief.getByRole('link', { name: audit.nav })).toHaveCount(0);

  // The Tenant Admin grants the role the keys; the Chief sees them after a reload, with no new login.
  await page.goto('/team');
  await page.getByRole('tab', { name: tr.team.tabs.roles }).click();
  await page.getByRole('button', { name: `${tr.team.edit} Şef` }).click();
  for (const key of ['visit.amend_closed', 'vehicle.amend_delivered', 'audit.read']) {
    await page.getByRole('checkbox', { name: key }).check();
  }
  await page.getByRole('button', { name: tr.team.save }).click();
  await expect(page.getByText('Şef', { exact: true })).toBeVisible();

  await chief.reload();
  await expect(chief.getByRole('button', { name: a.openVisit })).toBeVisible();
  await expect(chief.getByRole('button', { name: a.openVehicle })).toBeVisible();
  await expect(chief.getByRole('link', { name: audit.nav })).toBeVisible();
  await chiefContext.close();
});

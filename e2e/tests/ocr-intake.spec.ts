import { resources } from '@ge/i18n';
import { expect, test } from '@playwright/test';
import { fileURLToPath } from 'node:url';

import { accessToken, apiPost, provisionAndSignIn } from '../support/tenant.js';

const tr = resources.tr.common;
const fd = tr.frontDesk;
const suffix = Date.now().toString(36);
const fixture = fileURLToPath(new URL('../fixtures/plate-34abc123.png', import.meta.url));

test.skip(({ isMobile }) => isMobile, 'the OCR intake flow runs once per stack, on desktop');

test('scan a plate at intake, keep the photo and read the audit trail', async ({ page }) => {
  await provisionAndSignIn(page, {
    tenant: `OCR Garage ${suffix}`,
    adminLogin: `ocr-admin-${suffix}`,
    adminName: 'OCR Yönetici',
  });
  const token = await accessToken(page);
  const customer = await apiPost<{ customer: { id: string } }>(page.request, token, '/customers', {
    kind: 'person',
    displayName: `OCR Müşteri ${suffix}`,
  });

  await page.goto(`/intake?customerId=${customer.customer.id}`);
  await page.getByRole('button', { name: fd.intake.newVehicle }).click();
  await page.getByTestId('scan-file-plate').setInputFiles(fixture);
  const candidate = page.getByText(/34\s?ABC\s?123/u).first();
  await expect(candidate).toBeVisible({ timeout: 30_000 });
  await page.screenshot({ path: 'visual-output/parity/intake-scan.png', fullPage: true });
  await page.getByRole('button', { name: fd.scan.use }).click();
  await expect(page.getByRole('textbox', { name: fd.vehicles.plate, exact: true })).toHaveValue(
    /34\s?ABC\s?123/u,
  );
  await page.getByRole('button', { name: fd.common.save }).click();

  await page.getByLabel(fd.intake.dropoffName).fill('Ayşe Teslim');
  await page.getByLabel(fd.intake.dropoffPhone).fill('+905551112233');
  await page.getByLabel(fd.intake.odometerKm, { exact: true }).fill('4200');
  await page.getByRole('button', { name: fd.intake.submit }).click();

  await expect(page).toHaveURL(/\/visits\//u);
  await page.getByRole('tab', { name: fd.visits.tabs.parts }).click();
  await expect(page.getByRole('region', { name: tr.photos.title })).not.toContainText(
    tr.photos.empty,
  );

  await page.getByRole('link', { name: tr.audit.nav }).click();
  for (const action of ['ocr.scan', 'intake_capture.insert']) {
    await page.getByLabel(tr.audit.filters.action).fill(action);
    await page.getByRole('button', { name: tr.audit.filters.apply }).click();
    await expect(
      page.getByRole('button', { name: new RegExp(action.replace('.', '\\.'), 'u') }).first(),
    ).toBeVisible();
  }
});

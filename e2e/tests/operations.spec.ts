import { resources } from '@ge/i18n';
import { expect, test, type APIRequestContext, type Page } from '@playwright/test';

import { createPlatformAdmin } from '../support/stack.js';
import { totpNow } from '../support/totp.js';

const tr = resources.tr.common;
const work = tr.work;
const closure = tr.closure;
const photos = tr.photos;
// A valid 1x1 PNG.
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==',
  'base64',
);
const suffix = Date.now().toString(36);
const adminLogin = `ops-admin-${suffix}`;
const newPassword = 'Changed-Pass-2026!';
const plate = `34 OP ${suffix.toUpperCase().slice(-4)}`;
const code = `E2E-OPS-${suffix.toUpperCase()}`;

// One serial flow on the desktop project; sign-in is rate limited per IP, so staff sign in once.
test.describe.configure({ mode: 'serial' });
test.skip(({ isMobile }) => isMobile, 'operations flow runs once per stack, on desktop');

async function api<T>(
  request: APIRequestContext,
  token: string,
  method: 'POST',
  path: string,
  data: unknown,
): Promise<T> {
  const response = await request.fetch(`/api/v1${path}`, {
    method,
    data,
    headers: { authorization: `Bearer ${token}` },
  });
  expect(response.status(), `${method} ${path}`).toBeLessThan(300);
  return (await response.json()) as T;
}

/** Sets up the data the flow needs: a published template with a threshold and an open visit above it. */
let apiToken = '';
let revisionId = '';

async function seed(page: Page): Promise<string> {
  const refreshed = await page.request.post('/api/v1/auth/refresh');
  expect(refreshed.ok()).toBe(true);
  const { accessToken } = (await refreshed.json()) as { accessToken: string };
  apiToken = accessToken;
  const r = page.request;

  const template = await api<{
    id: string;
    revisions: { id: string; version: number }[];
  }>(r, accessToken, 'POST', '/templates', {
    code,
    content: {
      titleTr: 'Periyodik bakım',
      titleEn: 'Periodic service',
      titleEs: 'Mantenimiento periódico',
      suggestAtKm: 5000,
      items: [
        { labelTr: 'Yağ değişimi', labelEn: 'Oil change', labelEs: 'Cambio de aceite' },
        { labelTr: 'Fren kontrolü', labelEn: 'Brake check', labelEs: 'Revisión de frenos' },
      ],
    },
  });
  const draft = template.revisions[0];
  if (!draft) throw new Error('The template has no draft revision');
  revisionId = draft.id;
  await api(r, accessToken, 'POST', `/templates/${template.id}/revisions/${draft.id}/publish`, {
    version: draft.version,
  });

  const customer = await api<{ customer: { id: string } }>(r, accessToken, 'POST', '/customers', {
    kind: 'person',
    displayName: `Ops Test ${suffix}`,
  });
  const vehicle = await api<{ id: string }>(r, accessToken, 'POST', '/vehicles', {
    plate,
    customerId: customer.customer.id,
  });
  const visit = await api<{ visit: { id: string } }>(r, accessToken, 'POST', '/visits', {
    customerId: customer.customer.id,
    vehicleId: vehicle.id,
    odometerKm: 6200,
    dropoff: { name: 'Ops Test', phone: '+905551112233' },
  });
  return visit.visit.id;
}

test('a tenant admin works a visit: maintenance, free work, parts and voids', async ({ page }) => {
  const root = createPlatformAdmin();
  await page.goto('/admin/login');
  await page.getByLabel(tr.auth.loginName).fill(root.loginName);
  await page.getByLabel(tr.auth.password, { exact: true }).fill(root.password);
  await page.getByRole('button', { name: tr.admin.login.next }).click();
  await page.getByLabel(tr.admin.login.code).fill(totpNow(root.secret));
  await page.getByRole('button', { name: tr.admin.login.signIn }).click();
  await expect(page).toHaveURL(/\/admin\/tenants$/u);

  await page.goto('/admin/provision');
  await page.getByLabel(tr.admin.provision.name).fill(`OPS Garage ${suffix}`);
  await page.getByLabel(tr.admin.provision.locationName).fill('Merkez');
  await page.getByLabel(tr.admin.provision.adminLogin).fill(adminLogin);
  await page.getByLabel(tr.admin.provision.adminName).fill('OPS Yönetici');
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
  await expect(page.getByRole('heading', { name: 'Bugünün Özeti' })).toBeVisible();

  const visitId = await seed(page);
  await page.goto(`/visits/${visitId}`);
  await expect(page.getByText(plate).first()).toBeVisible();

  // Maintenance from the suggested template.
  await page.getByRole('button', { name: work.add, exact: true }).click();
  await page.getByRole('button', { name: work.kindMaintenance }).click();
  const suggested = page.getByRole('button', { name: new RegExp(work.suggested, 'u') });
  await expect(suggested).toBeVisible();
  await suggested.click();
  await page.getByRole('button', { name: work.confirm }).click();
  const maintenance = page.getByRole('article', { name: 'Periyodik bakım' });
  await expect(maintenance).toBeVisible();

  const oil = maintenance.getByRole('group', { name: 'Yağ değişimi' });
  await oil.getByRole('button', { name: work.status.done }).click();
  await expect(oil.getByRole('button', { name: work.status.done })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  const brake = maintenance.getByRole('group', { name: 'Fren kontrolü' });
  await brake.getByRole('button', { name: work.status.not_applicable }).click();
  await brake.getByLabel(work.reason).fill('Araçta fren yok');
  await brake.getByRole('button', { name: work.saveReason }).click();
  await expect(brake.getByText(/Araçta fren yok/u)).toBeVisible();

  // A part on the maintenance, then void it.
  await maintenance.getByLabel(work.partName).fill('Yağ filtresi');
  await maintenance.getByLabel(work.quantity).fill('1');
  await maintenance.getByRole('button', { name: work.addPart }).click();
  await expect(maintenance.getByText('Yağ filtresi')).toBeVisible();
  await maintenance
    .locator('li', { hasText: 'Yağ filtresi' })
    .getByRole('button', { name: work.void })
    .click();
  await page
    .getByRole('dialog', { name: work.voidPartTitle })
    .getByRole('button', { name: work.confirm })
    .click();
  await expect(maintenance.getByText(work.partVoided, { exact: true })).toBeVisible();

  // Free work with a note.
  await page.getByRole('button', { name: work.add, exact: true }).click();
  await page.getByRole('button', { name: work.kindFree }).click();
  await page.getByLabel(work.titleField).fill('Far ayarı');
  await page.getByLabel(work.note, { exact: true }).fill('Sol far yüksekliği ayarlandı');
  await page.getByRole('button', { name: work.create, exact: true }).click();
  await expect(page.getByRole('article', { name: 'Far ayarı' })).toBeVisible();

  // The actor is shown on the operations.
  await expect(page.getByText(/OPS Yönetici/u).first()).toBeVisible();

  // Photos: one on the intake, one on the free operation, then void one with a reason.
  await page.getByRole('tab', { name: tr.frontDesk.visits.tabs.parts }).click();
  const photoCard = page.getByRole('region', { name: photos.title });
  await photoCard.getByLabel(photos.file, { exact: true }).setInputFiles({
    name: 'intake.png',
    mimeType: 'image/png',
    buffer: PNG,
  });
  await photoCard.getByRole('button', { name: photos.add }).click();
  await expect(photoCard.getByRole('status')).toHaveText(photos.added);
  await photoCard.getByLabel(photos.attachTo).selectOption({ label: 'İşlem: Far ayarı' });
  await photoCard.getByLabel(photos.file, { exact: true }).setInputFiles({
    name: 'light.png',
    mimeType: 'image/png',
    buffer: PNG,
  });
  await photoCard.getByRole('button', { name: photos.add }).click();
  await expect(photoCard.getByRole('article')).toHaveCount(2);
  await expect(photoCard.getByText(photos.targetIntake, { exact: true })).toBeVisible();
  await expect(photoCard.getByText('İşlem: Far ayarı', { exact: true }).first()).toBeVisible();
  await expect(photoCard.getByRole('img').first()).toBeVisible();
  const intakePhoto = photoCard.getByRole('article').filter({ hasText: photos.targetIntake });
  await intakePhoto.getByRole('button', { name: photos.void, exact: true }).click();
  await intakePhoto.getByLabel(photos.voidReason).fill('Yanlış araç');
  await intakePhoto.getByRole('button', { name: photos.voidConfirm }).click();
  await expect(photoCard.getByRole('article')).toHaveCount(1);

  // The timeline names the work in the visit's language, not a generic fallback.
  await page.getByRole('tab', { name: tr.frontDesk.visits.tabs.timeline }).click();
  for (const code of [
    'operation.created',
    'checklist.item.updated',
    'part.added',
    'part.voided',
    'media.added',
    'media.voided',
  ] as const) {
    await expect(page.getByText(tr.frontDesk.events[code]).first()).toBeVisible();
  }

  // Closure shares this sign-in (staff sign-in is rate limited): a second visit with a pending
  // checklist item is closed (the reason is mandatory) and this one is canceled.
  const customer = await api<{ customer: { id: string } }>(
    page.request,
    apiToken,
    'POST',
    '/customers',
    { kind: 'person', displayName: `Close Me ${suffix}` },
  );
  const vehicle = await api<{ id: string }>(page.request, apiToken, 'POST', '/vehicles', {
    plate: `34 CL ${suffix.toUpperCase().slice(-4)}`,
    customerId: customer.customer.id,
  });
  const second = await api<{ visit: { id: string } }>(page.request, apiToken, 'POST', '/visits', {
    customerId: customer.customer.id,
    vehicleId: vehicle.id,
    odometerKm: 6200,
    dropoff: { name: `Close Me ${suffix}`, phone: '+905551112233' },
  });
  await api(page.request, apiToken, 'POST', `/visits/${second.visit.id}/operations`, {
    kind: 'maintenance',
    templateRevisionId: revisionId,
  });

  await page.goto(`/visits/${second.visit.id}`);
  await page.getByRole('tab', { name: tr.frontDesk.visits.tabs.handover }).click();
  await expect(page.getByText(/2 bekleyen madde var/u)).toBeVisible();
  await page.getByLabel(closure.resultSummary).fill('Bakım tamamlandı');
  const submit = page.getByRole('button', { name: closure.submitClose });
  await expect(submit).toBeDisabled();
  await page.getByLabel(closure.pendingReason).fill('Parça stokta yok');
  await submit.click();
  await expect(page.getByRole('status')).toHaveText(closure.closed);
  await expect(page.getByRole('tab', { name: tr.frontDesk.visits.tabs.timeline })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await expect(page.getByText(tr.frontDesk.events['visit.closed'], { exact: true })).toBeVisible();
  await expect(page.getByRole('note')).toContainText('Salt okunur');
  await page.getByRole('tab', { name: tr.frontDesk.visits.tabs.parts }).click();
  await expect(page.getByText(photos.locked)).toBeVisible();

  await page.goto(`/visits/${visitId}`);
  await page.getByRole('tab', { name: tr.frontDesk.visits.tabs.handover }).click();
  await page.getByRole('button', { name: closure.modeCancel }).click();
  await page.getByLabel(closure.cancelReason).fill('Müşteri vazgeçti');
  await page.getByRole('button', { name: closure.submitCancel }).click();
  await expect(page.getByRole('status')).toHaveText(closure.canceled);

  await page.goto('/visits');
  await expect(page.getByRole('listitem').filter({ hasText: `Close Me ${suffix}` })).toContainText(
    tr.frontDesk.visits.closed,
  );
  await expect(page.getByRole('listitem').filter({ hasText: `Ops Test ${suffix}` })).toContainText(
    tr.frontDesk.visits.canceled,
  );
});

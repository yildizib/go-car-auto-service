import { resources } from '@ge/i18n';
import { expect, test } from '@playwright/test';

import { createPlatformAdmin } from '../support/stack.js';
import { accessToken, provisionAndSignIn, seedOpenVisit } from '../support/tenant.js';
import { totpNow } from '../support/totp.js';

const tr = resources.tr.common;
const suffix = Date.now().toString(36);
const tenantName = `E2E Support ${suffix}`;
const plate = `34 SP ${suffix.toUpperCase().slice(-4)}`;

// Sign-in is rate limited per IP, so the flow runs once, serially, on the desktop project.
test.describe.configure({ mode: 'serial' });
test.skip(({ isMobile }) => isMobile, 'support session flow runs once per stack, on desktop');

test('a platform admin reads a tenant through a support session, then loses access', async ({
  page,
}) => {
  await provisionAndSignIn(page, {
    tenant: tenantName,
    adminLogin: `sp-admin-${suffix}`,
    adminName: 'Destek Yönetici',
  });
  const token = await accessToken(page);
  await seedOpenVisit(page.request, token, `Destek Müşteri ${suffix}`, plate);

  await page.context().clearCookies();
  const root = createPlatformAdmin();
  await page.goto('/admin/login');
  await page.getByLabel(tr.auth.loginName).fill(root.loginName);
  await page.getByLabel(tr.auth.password, { exact: true }).fill(root.password);
  await page.getByRole('button', { name: tr.admin.login.next }).click();
  await page.getByLabel(tr.admin.login.code).fill(totpNow(root.secret));
  await page.getByRole('button', { name: tr.admin.login.signIn }).click();
  await expect(page).toHaveURL(/\/admin\/tenants$/u);

  await page.getByRole('link', { name: tr.admin.support.nav }).click();
  await page.getByLabel(tr.admin.support.start.tenant).selectOption({ label: tenantName });
  await page.getByLabel(tr.admin.support.start.reason).fill('Müşteri kaydı incelemesi');
  await page.getByRole('button', { name: tr.admin.support.start.submit }).click();
  await expect(page).toHaveURL(/\/admin\/support\/[0-9a-f-]{36}$/u);
  const sessionId = /support\/([0-9a-f-]{36})$/u.exec(page.url())?.[1] ?? '';

  await page.getByRole('tab', { name: tr.admin.support.tabs.visits }).click();
  await expect(page.getByText(plate)).toBeVisible();
  await page.getByRole('tab', { name: tr.admin.support.tabs.audit }).click();
  await expect(page.getByText('support.session.started')).toBeVisible();

  const platformToken = (
    (await (await page.request.post('/api/v1/platform/auth/refresh')).json()) as {
      accessToken: string;
    }
  ).accessToken;
  const authorization = { authorization: `Bearer ${platformToken}` };

  await page.getByRole('button', { name: tr.admin.support.banner.end }).click();
  await expect(page.getByText(tr.admin.support.ended)).toBeVisible();

  const now = new Date();
  const query = new URLSearchParams({
    from: new Date(now.getTime() - 86_400_000).toISOString(),
    to: now.toISOString(),
  });
  const denied = await page.request.get(
    `/api/v1/platform/support/sessions/${sessionId}/visits?${query.toString()}`,
    { headers: authorization },
  );
  expect(denied.status()).toBe(403);
  expect(((await denied.json()) as { code: string }).code).toBe('support_session_inactive');
});

import { resources } from '@ge/i18n';
import { expect, test, type Page } from '@playwright/test';

const tr = resources.tr.common;
const en = resources.en.common;

/** Waits until a service worker is active for the page and controls it. */
async function waitForControllingSw(page: Page): Promise<string> {
  await page.evaluate(() => navigator.serviceWorker.ready);
  // A fresh SW (no clientsClaim) controls only navigations after activation.
  if (!(await page.evaluate(() => navigator.serviceWorker.controller !== null))) {
    await page.reload();
  }
  return page.evaluate(() => navigator.serviceWorker.controller?.scriptURL ?? '');
}

test('staff shell loads and reports healthy', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: tr.app.staffTitle })).toBeVisible();
  await expect(page.getByText(tr.status.ok)).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('language switch persists across reloads', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('combobox', { name: tr.language.label }).selectOption('en');
  await expect(page.getByRole('heading', { name: en.app.staffTitle })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('heading', { name: en.app.staffTitle })).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  expect(await page.evaluate(() => localStorage.length)).toBe(0);
});

test('staff SW does not control the admin app', async ({ page }) => {
  await page.goto('/');
  expect(await waitForControllingSw(page)).toMatch(/\/sw\.js$/);

  await page.goto('/admin/');
  await expect(page.getByRole('heading', { name: tr.app.adminTitle })).toBeVisible();
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  const controller = await page.evaluate(() => navigator.serviceWorker.controller?.scriptURL ?? '');
  expect(controller).toMatch(/\/admin\/sw\.js$/);
});

test('api is never served from the SW cache', async ({ page, context }) => {
  await page.goto('/');
  expect(await waitForControllingSw(page)).toMatch(/\/sw\.js$/);
  // Prime: a successful online request must not be cached either.
  expect(await page.evaluate(async () => (await fetch('/api/v1/health')).status)).toBe(200);

  await context.setOffline(true);
  const outcome = await page.evaluate(async () => {
    try {
      const response = await fetch('/api/v1/health');
      return `status ${response.status}`;
    } catch {
      return 'rejected';
    }
  });
  await context.setOffline(false);
  expect(outcome).toBe('rejected');
});

test('admin deep link renders the admin shell, not the staff app', async ({ page }) => {
  await page.goto('/admin/tenants');
  await expect(page.getByRole('heading', { name: tr.app.adminTitle })).toBeVisible();
  await expect(page).toHaveURL(/\/admin\/login$/u);
  await expect(page.getByRole('heading', { name: tr.admin.login.title })).toBeVisible();
  await expect(page.getByRole('heading', { name: tr.app.staffTitle })).toHaveCount(0);
});

test('staff shell still loads offline from the SW precache', async ({ page, context }) => {
  await page.goto('/');
  await waitForControllingSw(page);
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByRole('heading', { name: tr.app.staffTitle })).toBeVisible();
  await expect(page.getByRole('alert')).toContainText(tr.status.unavailable);
  await context.setOffline(false);
});

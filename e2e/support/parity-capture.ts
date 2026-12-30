import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import type { Page } from '@playwright/test';

const here = dirname(fileURLToPath(import.meta.url));
const prototypeUrl = pathToFileURL(
  join(here, '..', '..', 'docs', 'pwa-prototype', 'staff.html'),
).href;
export const parityDir = join(here, '..', 'visual-output', 'parity');

/** A staff screen compared against the prototype. */
export interface ParityScreen {
  name: string;
  /** Opens the screen in the prototype (a single-page mock driven by clicks). */
  openPrototype: (page: Page) => Promise<void>;
  /** App path for the screen; `{visit}` and `{customer}` are replaced with seeded ids. */
  appPath: string;
  /** Optional steps after the app page loads, e.g. selecting a tab. */
  openApp?: (page: Page) => Promise<void>;
  /** Heading texts and control labels the prototype shows, which the app must also show. */
  landmarks: { role: 'heading' | 'button' | 'tab' | 'link'; name: string }[];
}

const nav = (view: string) => async (page: Page) => {
  await page.locator(`.sidebar [data-nav="${view}"]`).click();
};

const openFirstVisit = async (page: Page) => {
  await nav('visits')(page);
  await page.locator('[data-act="open-visit"]').first().click();
};

export const screens: ParityScreen[] = [
  {
    name: 'home',
    openPrototype: async () => {},
    appPath: '/',
    landmarks: [
      { role: 'heading', name: 'Bugünün Özeti' },
      { role: 'heading', name: 'Beklenen Randevular' },
      { role: 'heading', name: 'Açık Ziyaretler' },
    ],
  },
  {
    name: 'appointments',
    openPrototype: nav('appointments'),
    appPath: '/appointments',
    landmarks: [{ role: 'heading', name: 'Randevular' }],
  },
  {
    name: 'customers',
    openPrototype: nav('customers'),
    appPath: '/customers',
    landmarks: [
      { role: 'heading', name: 'Müşteri & Araçlar' },
      { role: 'heading', name: 'Müşteriler (1)' },
    ],
  },
  {
    name: 'customer-detail',
    openPrototype: async (page) => {
      await nav('customers')(page);
      await page.locator('[data-act="gs-cust"]').first().click();
    },
    appPath: '/customers/{customer}',
    landmarks: [{ role: 'heading', name: 'Servis Geçmişi' }],
  },
  {
    name: 'intake',
    openPrototype: nav('intake'),
    appPath: '/intake',
    landmarks: [{ role: 'heading', name: 'Araç Kabulü' }],
  },
  {
    name: 'visits',
    openPrototype: nav('visits'),
    appPath: '/visits',
    landmarks: [
      { role: 'heading', name: 'Servis Ziyaretleri' },
      { role: 'button', name: '＋ Yeni Kabul' },
    ],
  },
  {
    name: 'visit-detail',
    openPrototype: openFirstVisit,
    appPath: '/visits/{visit}',
    landmarks: [
      { role: 'link', name: '← Ziyaret Listesi' },
      { role: 'button', name: 'Servis Geçmişi' },
      { role: 'tab', name: 'İşlemler' },
      { role: 'tab', name: 'Parça & Foto' },
      { role: 'tab', name: 'Zaman Çizelgesi' },
      { role: 'tab', name: 'Teslim / İptal' },
    ],
  },
  {
    name: 'visit-handover',
    openPrototype: async (page) => {
      await openFirstVisit(page);
      await page.locator('[data-act="visit-tab"][data-val="close"]').click();
    },
    appPath: '/visits/{visit}',
    openApp: async (page) => {
      await page.getByRole('tab', { name: 'Teslim / İptal' }).click();
    },
    landmarks: [
      { role: 'button', name: 'Teslim Ederek Kapat' },
      { role: 'button', name: 'İptal Et' },
    ],
  },
  {
    name: 'visit-photos',
    openPrototype: async (page) => {
      await openFirstVisit(page);
      await page.locator('[data-act="visit-tab"][data-val="parts"]').click();
    },
    appPath: '/visits/{visit}',
    openApp: async (page) => {
      await page.getByRole('tab', { name: 'Parça & Foto' }).click();
    },
    landmarks: [
      { role: 'heading', name: 'Fotoğraflar' },
      { role: 'button', name: 'Fotoğraf Ekle' },
    ],
  },
  {
    name: 'audit',
    openPrototype: nav('audit'),
    appPath: '/audit',
    landmarks: [{ role: 'heading', name: 'Denetim İzi (Audit)' }],
  },
  {
    name: 'team',
    openPrototype: nav('admin'),
    appPath: '/team',
    landmarks: [{ role: 'heading', name: 'Ekip, Roller & Lokasyonlar' }],
  },
];

/** Opens the prototype in the Turkish staff view and captures `<name>-prototype.png`. */
export async function capturePrototype(page: Page, screen: ParityScreen): Promise<void> {
  mkdirSync(parityDir, { recursive: true });
  await page.goto(prototypeUrl);
  await page.waitForLoadState('networkidle');
  await screen.openPrototype(page);
  await page.screenshot({
    path: join(parityDir, `${screen.name}-prototype.png`),
    fullPage: true,
  });
}

/** Captures `<name>-app.png` of the already-open app screen. */
export async function captureApp(page: Page, screen: ParityScreen): Promise<void> {
  mkdirSync(parityDir, { recursive: true });
  await page.waitForLoadState('networkidle');
  await page
    .getByText('Yükleniyor')
    .first()
    .waitFor({ state: 'detached', timeout: 5000 })
    .catch(() => undefined);
  await page.screenshot({ path: join(parityDir, `${screen.name}-app.png`), fullPage: true });
}

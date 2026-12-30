import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { expect, test, type Page } from '@playwright/test';

const here = dirname(fileURLToPath(import.meta.url));
const prototypeDir = join(here, '..', '..', 'docs', 'pwa-prototype');
const outputDir = join(here, '..', 'visual-output');

interface Tokens {
  background: string;
  font: string;
  brand: string;
  accent: string;
  themeColor: string;
}

interface TokenSource {
  /** CSS variable holding the brand colour, or null to read the brand bar background. */
  brandVar: string | null;
  accentVar: string;
}

const surfaces = [
  { name: 'staff', prototype: 'staff.html', app: '/login' },
  { name: 'admin', prototype: 'admin.html', app: '/admin/login' },
] as const;

const prototypeSource: TokenSource = { brandVar: '--brand', accentVar: '--accent' };
const appSource: TokenSource = { brandVar: '--color-brand', accentVar: '--color-accent' };

/** Reads the shared design tokens as computed (normalised) values. */
function readTokens(page: Page, source: TokenSource): Promise<Tokens> {
  return page.evaluate(({ brandVar, accentVar }) => {
    const colourOf = (cssVar: string): string => {
      const probe = document.createElement('div');
      probe.style.backgroundColor = `var(${cssVar})`;
      document.body.append(probe);
      const value = getComputedStyle(probe).backgroundColor;
      probe.remove();
      return value;
    };
    const header = document.querySelector('aside, header');
    const body = getComputedStyle(document.body);
    return {
      background: body.backgroundColor,
      font: body.fontFamily,
      brand: brandVar ? colourOf(brandVar) : header ? getComputedStyle(header).backgroundColor : '',
      accent: colourOf(accentVar),
      themeColor:
        document
          .querySelector('meta[name="theme-color"]')
          ?.getAttribute('content')
          ?.toLowerCase() ?? '',
    };
  }, source);
}

for (const surface of surfaces) {
  test(`${surface.name} app matches the prototype design tokens`, async ({ page }, testInfo) => {
    mkdirSync(outputDir, { recursive: true });
    const shot = (kind: string) =>
      join(outputDir, `${surface.name}-${testInfo.project.name}-${kind}.png`);

    await page.goto(pathToFileURL(join(prototypeDir, surface.prototype)).href);
    await page.waitForLoadState('networkidle');
    const prototype = await readTokens(page, prototypeSource);
    await page.screenshot({ path: shot('prototype') });

    await page.goto(surface.app);
    await expect(page.locator('aside h1, header h1')).toBeVisible();
    const app = await readTokens(page, appSource);
    await page.screenshot({ path: shot('app') });

    expect(prototype.brand).not.toBe('');
    expect(app).toEqual(prototype);
  });
}

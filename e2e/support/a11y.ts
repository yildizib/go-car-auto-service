import AxeBuilder from '@axe-core/playwright';
import { expect, type Page } from '@playwright/test';

const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];
const BLOCKING = new Set(['serious', 'critical']);

/**
 * Scans the current page with axe (WCAG 2.1 A and AA). Every violation is printed; serious and
 * critical ones fail the test softly, so one run lists the findings of every route.
 * Callers wait for the page's main heading before scanning.
 */
export async function scanPage(page: Page, label: string): Promise<void> {
  const { violations } = await new AxeBuilder({ page }).withTags(TAGS).analyze();
  for (const v of violations) {
    const targets = v.nodes.map((n) => n.target.join(' ')).join(' | ');
    console.log(`a11y [${label}] ${v.impact ?? 'n/a'} ${v.id}: ${targets}`);
  }
  const blocking = violations.filter((v) => BLOCKING.has(v.impact ?? ''));
  expect
    .soft(
      blocking.map((v) => `${v.id} (${v.impact})`),
      `serious or critical axe violations on ${label}`,
    )
    .toEqual([]);
}

import { defineConfig } from '@playwright/test';

import base from './playwright.config';

/** Visual parity run: prototype vs. running app (`pnpm --filter @ge/e2e test:visual`). */
export default defineConfig({
  ...base,
  testIgnore: [],
  testMatch: ['visual.spec.ts', 'parity.spec.ts'],
  use: { ...base.use, serviceWorkers: 'block' },
});

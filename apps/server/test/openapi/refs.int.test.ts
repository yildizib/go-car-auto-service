import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildOpenApi } from '../../src/app/app.js';
import { startTestApp, type TestApp } from '../support/app.js';

describe('OpenAPI document', () => {
  let t: TestApp;
  beforeAll(async () => {
    t = await startTestApp();
  }, 120_000);
  afterAll(async () => {
    await t.stop();
  });

  it('has no $ref pointing at a missing component schema', () => {
    const doc = buildOpenApi(t.app);
    const known = new Set(Object.keys(doc.components?.schemas ?? {}));
    const refs = [
      ...JSON.stringify(doc).matchAll(/"\$ref":"#\/components\/schemas\/([^"]+)"/g),
    ].map((m) => m[1] ?? '');
    expect(refs.filter((name) => !known.has(name))).toEqual([]);
  });
});

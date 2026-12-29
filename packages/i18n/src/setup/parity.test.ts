import { describe, expect, it } from 'vitest';
import { resources, SUPPORTED_LOCALES } from '../index.js';

type Tree = { [key: string]: string | Tree };

function flatten(tree: Tree, prefix = ''): Record<string, string> {
  return Object.entries(tree).reduce<Record<string, string>>((acc, [key, value]) => {
    const path = prefix ? `${prefix}.${key}` : key;
    return typeof value === 'string'
      ? { ...acc, [path]: value }
      : { ...acc, ...flatten(value, path) };
  }, {});
}

describe('locale resources', () => {
  const flat = Object.fromEntries(
    SUPPORTED_LOCALES.map((lng) => [lng, flatten(resources[lng].common)]),
  );

  it('have identical key sets', () => {
    const trKeys = Object.keys(flat.tr!).sort();
    for (const lng of SUPPORTED_LOCALES) {
      expect(Object.keys(flat[lng]!).sort(), lng).toEqual(trKeys);
    }
  });

  it('have no empty values', () => {
    for (const lng of SUPPORTED_LOCALES) {
      for (const [key, value] of Object.entries(flat[lng]!)) {
        expect(value.trim(), `${lng}:${key}`).not.toBe('');
      }
    }
  });

  it('cover the slice 0 keys', () => {
    expect(Object.keys(flat.tr!)).toEqual(
      expect.arrayContaining([
        'app.staffTitle',
        'app.adminTitle',
        'status.ok',
        'status.unavailable',
        'status.checking',
        'language.label',
      ]),
    );
  });
});

import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { findUndefinedKeys, placeholders, type SourceFile } from './audit.js';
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

  it('use the same interpolation placeholders in every language', () => {
    for (const [key, value] of Object.entries(flat.tr!)) {
      for (const lng of SUPPORTED_LOCALES) {
        expect(placeholders(flat[lng]![key]!), `${lng}:${key}`).toEqual(placeholders(value));
      }
    }
  });

  it('define every literal key the apps use', () => {
    const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../../../apps');
    const sources: SourceFile[] = [];
    const walk = (dir: string): void => {
      for (const name of readdirSync(dir)) {
        const path = join(dir, name);
        if (statSync(path).isDirectory()) walk(path);
        else if (/\.tsx?$/.test(name) && !/\.(test|audit\.test)\.tsx?$/.test(name)) {
          sources.push({ file: path.replace(root, 'apps'), text: readFileSync(path, 'utf8') });
        }
      }
    };
    walk(join(root, 'staff/src'));
    walk(join(root, 'admin/src'));
    expect(sources.length).toBeGreaterThan(20);
    expect(findUndefinedKeys(sources, new Set(Object.keys(flat.tr!)))).toEqual([]);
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

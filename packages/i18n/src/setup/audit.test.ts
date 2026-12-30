import { describe, expect, it } from 'vitest';
import { findUndefinedKeys, placeholders } from './audit.js';

describe('placeholders', () => {
  it('returns sorted unique names', () => {
    expect(placeholders('Hi {{name}} {{ count }} {{name}}')).toEqual(['count', 'name']);
  });
  it('returns nothing for plain text', () => {
    expect(placeholders('Plain')).toEqual([]);
  });
});

describe('findUndefinedKeys', () => {
  const text = 't(\'x.y\') t(`x.${k}`) t(key) i18n.t("a.b")';
  it('reports literal keys that are not defined and skips dynamic ones', () => {
    expect(findUndefinedKeys([{ file: 'a.tsx', text }], new Set())).toEqual([
      { file: 'a.tsx', key: 'x.y' },
      { file: 'a.tsx', key: 'a.b' },
    ]);
  });
  it('accepts plural forms of a key', () => {
    const src = [{ file: 'a.tsx', text: "t('n.items', { count: 2 })" }];
    expect(findUndefinedKeys(src, new Set(['n.items_one', 'n.items_other']))).toEqual([]);
  });
  it('reports nothing when every literal key is defined', () => {
    expect(findUndefinedKeys([{ file: 'a.tsx', text }], new Set(['x.y', 'a.b']))).toEqual([]);
  });
});

import { describe, expect, it } from 'vitest';
import {
  digitsOnly,
  foldSearch,
  canonicalPhone,
  maskNationalId,
  normalizePlate,
  normalizeVin,
} from './normalize.js';

describe('normalize', () => {
  it('normalises plates to upper-case letters and digits', () => {
    expect(normalizePlate('34 abc 123')).toBe('34ABC123');
    expect(normalizePlate('34-ABC-123')).toBe('34ABC123');
    expect(normalizePlate('34-ıİ 1')).toBe('34II1');
    expect(normalizePlate('B-AB 1234')).toBe('BAB1234');
  });
  it('trims and upper-cases VINs', () => {
    expect(normalizeVin(' wvwzzz1jzxw000001 ')).toBe('WVWZZZ1JZXW000001');
  });
  it('folds Turkish case and diacritics for search', () => {
    expect(foldSearch('İSTANBUL Şişli')).toBe('istanbul sisli');
    expect(foldSearch('ıstanbul')).toBe(foldSearch('Istanbul'));
    expect(foldSearch('istanbul')).toBe(foldSearch('İSTANBUL'));
    expect(foldSearch('  Çağrı   Öz ')).toBe('cagri oz');
  });
  it('keeps digits only', () => {
    expect(digitsOnly('+90 (532) 111 22 33')).toBe('905321112233');
  });
  it('canonicalises phone numbers across formats', () => {
    expect(canonicalPhone('0532 111 22 33')).toBe('5321112233');
    expect(canonicalPhone('+90 532 111 22 33')).toBe('5321112233');
    expect(canonicalPhone('0090 532 111 22 33')).toBe('5321112233');
    expect(canonicalPhone('5321112233')).toBe('5321112233');
  });
  it('masks all but the last three characters of a national id', () => {
    expect(maskNationalId('12345678901')).toBe('********901');
    expect(maskNationalId(null)).toBeNull();
    expect(maskNationalId('12')).toBe('**');
  });
});

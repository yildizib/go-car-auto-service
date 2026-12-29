/** Turkish-aware text normalisation shared by search and uniqueness checks. */

function upperLetters(input: string): string {
  // Map Turkish dotted/dotless i to I before the locale-independent upper-casing.
  return input.replace(/[iıİ]/g, 'I').toUpperCase();
}

/** Upper-case letters and digits only; `İ`/`ı` become `I`. */
export function normalizePlate(input: string): string {
  return upperLetters(input).replace(/[^\p{L}\p{N}]/gu, '');
}

export function normalizeVin(input: string): string {
  return input.trim().toUpperCase();
}

const TURKISH_FOLD: Record<string, string> = {
  İ: 'i',
  I: 'i',
  ı: 'i',
  ş: 's',
  Ş: 's',
  ğ: 'g',
  Ğ: 'g',
  ü: 'u',
  Ü: 'u',
  ö: 'o',
  Ö: 'o',
  ç: 'c',
  Ç: 'c',
};

/** Lower-case, fold Turkish letters and other diacritics, collapse whitespace. */
export function foldSearch(input: string): string {
  const mapped = input.replace(/[İIıŞşĞğÜüÖöÇç]/g, (c) => TURKISH_FOLD[c] ?? c);
  return mapped
    .normalize('NFD')
    .replace(/\p{M}+/gu, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

export function digitsOnly(input: string): string {
  return input.replace(/\D+/g, '');
}

/** All but the last three characters become `*`. */
export function maskNationalId(value: string | null): string | null {
  if (value === null) return null;
  if (value.length <= 3) return '*'.repeat(value.length);
  return '*'.repeat(value.length - 3) + value.slice(-3);
}

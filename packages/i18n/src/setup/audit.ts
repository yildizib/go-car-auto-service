/** Interpolation names used in a translation string, sorted and unique. */
export function placeholders(value: string): string[] {
  const names = [...value.matchAll(/\{\{\s*([\w.]+)\s*\}\}/g)].map((m) => m[1]!);
  return [...new Set(names)].sort();
}

export interface SourceFile {
  file: string;
  text: string;
}

const PLURAL_SUFFIXES = ['zero', 'one', 'two', 'few', 'many', 'other'];

/** A key is defined directly or through any i18next plural form (`key_one`, `key_other`, ...). */
function isDefined(key: string, defined: Set<string>): boolean {
  return defined.has(key) || PLURAL_SUFFIXES.some((suffix) => defined.has(`${key}_${suffix}`));
}

/** Literal `t('a.b')` keys that no locale defines; template literals and variables are skipped. */
export function findUndefinedKeys(
  sources: SourceFile[],
  definedKeys: Set<string>,
): { file: string; key: string }[] {
  const found: { file: string; key: string }[] = [];
  for (const { file, text } of sources) {
    for (const m of text.matchAll(/\bt\(\s*(['"])([^'"`$]+)\1/g)) {
      const key = m[2]!;
      if (!isDefined(key, definedKeys)) found.push({ file, key });
    }
  }
  return found;
}

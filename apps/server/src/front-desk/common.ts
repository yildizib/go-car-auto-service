import { sql, type SQL } from 'drizzle-orm';
import { notFound, conflict, versionConflict } from '../tenant-admin/common.js';

export { notFound, conflict, versionConflict };

export const SEARCH_LIMIT = 20;

/** Escapes `%`, `_` and `\` so user input is matched literally by LIKE. */
export function likeContains(value: string): string {
  return `%${value.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
}

export const nowUtc = (): SQL => sql`now()`;

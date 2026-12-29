import { ConflictException, NotFoundException } from '@nestjs/common';

export const notFound = (code = 'not_found') => new NotFoundException({ code });
export const versionConflict = () => new ConflictException({ code: 'version_conflict' });
export const conflict = (code: string) => new ConflictException({ code });

/** Drizzle wraps driver errors, so the Postgres code can sit on `cause`. */
export function isUniqueViolation(error: unknown): boolean {
  const code = (e: unknown): unknown =>
    typeof e === 'object' && e ? (e as { code?: unknown }).code : undefined;
  const cause =
    typeof error === 'object' && error ? (error as { cause?: unknown }).cause : undefined;
  return code(error) === '23505' || code(cause) === '23505';
}

export const unique = <T>(values: readonly T[]): T[] => [...new Set(values)];

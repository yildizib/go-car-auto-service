import { ApiError } from '@ge/api-client';
import { useTranslation } from 'react-i18next';

const KNOWN = new Set(['invalid_credentials', 'temporary_password_expired', 'rate_limited']);

export function codeOf(error: unknown): string | undefined {
  if (!(error instanceof ApiError)) return undefined;
  const body = error.body;
  if (typeof body !== 'object' || body === null || !('code' in body)) return undefined;
  return typeof body.code === 'string' ? body.code : undefined;
}

/** Maps an API failure to a translated message; unknown codes get a generic one. */
export function useApiErrorMessage(): (error: unknown) => string {
  const { t } = useTranslation();
  return (error) => {
    const code = codeOf(error);
    return code && KNOWN.has(code) ? t(`auth.errors.${code}`) : t('auth.errors.generic');
  };
}

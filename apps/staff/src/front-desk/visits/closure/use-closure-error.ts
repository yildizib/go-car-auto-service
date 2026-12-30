import { ApiError } from '@ge/api-client';
import { useTranslation } from 'react-i18next';
import { codeOf } from '../../../auth/error-message.js';

const KNOWN = new Set([
  'pending_reason_required',
  'visit_not_open',
  'version_conflict',
  'wrong_location',
]);

/** Maps a close or cancel failure to its translated message. */
export function useClosureError(): (error: unknown) => string {
  const { t } = useTranslation();
  return (error) => {
    const code = codeOf(error);
    if (code && KNOWN.has(code)) return t(`closure.errors.${code}`);
    if (error instanceof ApiError && error.status === 403) return t('closure.errors.forbidden');
    return t('closure.errors.generic');
  };
}

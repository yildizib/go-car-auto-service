import { ApiError } from '@ge/api-client';
import { useTranslation } from 'react-i18next';
import { codeOf } from '../../auth/error-message.js';

const KNOWN = new Set([
  'version_conflict',
  'vin_taken',
  'wrong_location',
  'no_change',
  'visit_not_closed',
  'vehicle_not_delivered',
]);

/** Maps an amendment failure to its translated message. */
export function useAmendmentError(): (error: unknown) => string {
  const { t } = useTranslation();
  return (error) => {
    const code = codeOf(error);
    if (code && KNOWN.has(code)) return t(`amendments.errors.${code}`);
    if (error instanceof ApiError && error.status === 403) return t('amendments.errors.forbidden');
    return t('amendments.errors.generic');
  };
}

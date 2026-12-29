import { useTranslation } from 'react-i18next';
import { codeOf } from '../auth/error-message.js';

const KNOWN = new Set([
  'version_conflict',
  'vin_taken',
  'primary_contact_required',
  'vehicle_locked',
  'has_open_visit',
  'wrong_location',
  'appointment_not_scheduled',
  'appointment_already_converted',
  'customer_inactive',
  'vehicle_inactive',
  'customer_not_current',
  'location_not_assigned',
  'location_inactive',
]);

/** Maps a front-desk API failure to its translated message. */
export function useFrontDeskErrorMessage(): (error: unknown) => string {
  const { t } = useTranslation();
  return (error) => {
    const code = codeOf(error);
    return code && KNOWN.has(code) ? t(`frontDesk.errors.${code}`) : t('frontDesk.errors.generic');
  };
}

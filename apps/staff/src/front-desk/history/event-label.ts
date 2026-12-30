import { useTranslation } from 'react-i18next';

/** Every timeline `event_code` the server writes; each needs text in all locales. */
export const EVENT_CODES = [
  'appointment.created',
  'appointment.updated',
  'appointment.canceled',
  'appointment.converted',
  'visit.opened',
  'visit.handover.dropoff',
  'visit.closed',
  'visit.canceled',
  'operation.created',
  'operation.voided',
  'checklist.item.updated',
  'part.added',
  'part.voided',
  'media.added',
  'media.voided',
  'visit.amended',
  'vehicle.amended',
] as const;

const KNOWN = new Set<string>(EVENT_CODES);

/** Localised timeline label; an unrecognised code (newer server) shows a safe generic text. */
export function useEventLabel(): (eventCode: string) => string {
  const { t } = useTranslation();
  return (code) =>
    KNOWN.has(code) ? t(`frontDesk.events.${code}`) : t('frontDesk.events.unknown');
}

import type { VisitDetailView } from '@ge/api-client';
import { Button, StatusBadge } from '@ge/ui';
import { Link } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { useSession } from '../../auth/use-session.js';

const TONE = { open: 'ok', closed: 'info', canceled: 'err' } as const;

/** Whether the viewer may edit: the visit is open and at the active location. */
export function useVisitEditable(visit: VisitDetailView['visit']): boolean {
  const { session } = useSession();
  return visit.status === 'open' && session?.activeLocation?.id === visit.locationId;
}

/** Back link, plate · short id, customer · location · km, status badge, history button, read-only callout. */
export function VisitHeader({
  visit,
  onHistory,
}: {
  visit: VisitDetailView['visit'];
  onHistory: () => void;
}) {
  const { t, i18n } = useTranslation();
  const { session } = useSession();
  const editable = useVisitEditable(visit);
  const location = session?.locations.find((l) => l.id === visit.locationId)?.name;
  const km =
    visit.odometerKm === null
      ? (visit.odometerUnavailableReason ?? '—')
      : `${visit.odometerKm.toLocaleString(i18n.language)} km`;
  return (
    <div className="grid gap-3">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div className="grid gap-1">
          <Link to="/visits" className="text-sm font-bold text-brand">
            {t('frontDesk.visits.listBack')}
          </Link>
          <h2 className="text-2xl font-extrabold">
            {visit.plate} · {visit.id.slice(0, 8)}
          </h2>
          <p className="text-sm text-ink-2">
            {[visit.customerName, location, km].filter(Boolean).join(' · ')}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <StatusBadge tone={TONE[visit.status]}>
            {t(`frontDesk.visits.${visit.status}`)}
          </StatusBadge>
          <Button size="sm" variant="ghost" onClick={onHistory}>
            {t('frontDesk.visits.history')}
          </Button>
        </div>
      </div>
      {editable ? null : (
        <p role="note" className="rounded-lg bg-warn-bg p-3 text-sm font-bold text-warn-ink">
          {t('frontDesk.visits.readOnly')}
        </p>
      )}
    </div>
  );
}

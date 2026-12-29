import type { HistoryEntry, HistoryView } from '@ge/api-client';
import { StatusBadge } from '@ge/ui';
import { Link } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { formatInstant } from '../../time/local-time.js';
import { useEventLabel } from './event-label.js';

export function Timeline({ entries, label }: { entries: HistoryEntry[]; label: string }) {
  const { i18n } = useTranslation();
  const eventLabel = useEventLabel();
  return (
    <ul aria-label={label} className="grid gap-2">
      {entries.map((e) => (
        <li key={e.id} className="rounded-lg bg-surface p-3 text-sm shadow-card">
          <strong>{eventLabel(e.eventCode)}</strong>
          <span className="ml-2 text-xs text-ink-2">
            {formatInstant(e.occurredAt, i18n.language)} · {e.actorName}
          </span>
        </li>
      ))}
    </ul>
  );
}

/** Visits, appointments, ownership and timeline for a customer or a vehicle. */
export function HistoryCard({ history }: { history: HistoryView }) {
  const { t, i18n } = useTranslation();
  const empty =
    history.visits.length === 0 &&
    history.appointments.length === 0 &&
    history.timeline.length === 0 &&
    (history.associations?.length ?? 0) === 0;
  if (empty) return <p className="text-sm">{t('frontDesk.history.none')}</p>;
  return (
    <div className="grid gap-3">
      {history.visits.length > 0 ? (
        <>
          <h4 className="text-xs font-extrabold uppercase text-ink-2">
            {t('frontDesk.history.visits')}
          </h4>
          <ul className="grid gap-2">
            {history.visits.map((v) => (
              <li key={v.id} className="rounded-lg bg-surface p-3 text-sm shadow-card">
                <Link
                  to="/visits/$visitId"
                  params={{ visitId: v.id }}
                  className="font-bold text-brand underline"
                >
                  {v.plate}
                </Link>{' '}
                · {formatInstant(v.openedAt, i18n.language)}{' '}
                <StatusBadge tone={v.status === 'open' ? 'info' : 'ok'}>
                  {t(`frontDesk.visits.${v.status}`)}
                </StatusBadge>
              </li>
            ))}
          </ul>
        </>
      ) : null}
      {history.appointments.length > 0 ? (
        <>
          <h4 className="text-xs font-extrabold uppercase text-ink-2">
            {t('frontDesk.history.appointments')}
          </h4>
          <ul className="grid gap-2">
            {history.appointments.map((a) => (
              <li key={a.id} className="rounded-lg bg-surface p-3 text-sm shadow-card">
                {formatInstant(a.scheduledAt, i18n.language)} ·{' '}
                {t(`frontDesk.appointments.status.${a.status}`)}
              </li>
            ))}
          </ul>
        </>
      ) : null}
      {history.associations && history.associations.length > 0 ? (
        <>
          <h4 className="text-xs font-extrabold uppercase text-ink-2">
            {t('frontDesk.history.owners')}
          </h4>
          <ul className="grid gap-2">
            {history.associations.map((o) => (
              <li
                key={`${o.customer.id}-${o.validFrom}`}
                className="rounded-lg bg-surface p-3 text-sm shadow-card"
              >
                {o.customer.label} · {formatInstant(o.validFrom, i18n.language)}
                {o.validTo
                  ? ` – ${formatInstant(o.validTo, i18n.language)}`
                  : ` (${t('frontDesk.history.current')})`}
              </li>
            ))}
          </ul>
        </>
      ) : null}
      {history.timeline.length > 0 ? (
        <>
          <h4 className="text-xs font-extrabold uppercase text-ink-2">
            {t('frontDesk.history.timeline')}
          </h4>
          <Timeline entries={history.timeline} label={t('frontDesk.history.timeline')} />
        </>
      ) : null}
    </div>
  );
}

import { useGetVisit } from '@ge/api-client';
import { StatusBadge } from '@ge/ui';
import { Link } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { formatInstant } from '../../time/local-time.js';
import { Timeline } from '../history/history-card.js';
import { WorkSection } from './work/work-section.js';

/** Visit detail: odometer, handovers (national ID only ever masked) and the timeline. */
export function VisitDetail({ visitId }: { visitId: string }) {
  const { t, i18n } = useTranslation();
  const result = useGetVisit(visitId);
  const detail = result.data;
  return (
    <section className="grid gap-3" aria-label={t('frontDesk.visits.title')}>
      <h2 className="text-xl font-extrabold">{t('frontDesk.visits.title')}</h2>
      <Link to="/visits" className="text-sm font-bold text-brand underline">
        {t('frontDesk.visits.back')}
      </Link>
      {result.isPending ? <p className="text-sm">{t('frontDesk.common.loading')}</p> : null}
      {detail ? (
        <>
          <div className="rounded-lg bg-surface p-4 shadow-card">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <strong>
                {detail.visit.plate} · {detail.visit.customerName}
              </strong>
              <StatusBadge tone={detail.visit.status === 'open' ? 'info' : 'ok'}>
                {t(`frontDesk.visits.${detail.visit.status}`)}
              </StatusBadge>
            </div>
            <p className="text-sm text-ink-2">
              {formatInstant(detail.visit.openedAt, i18n.language)} ·{' '}
              {t('frontDesk.visits.odometer')}:{' '}
              {detail.visit.odometerKm ?? detail.visit.odometerUnavailableReason ?? '—'}
            </p>
          </div>
          <h3 className="text-sm font-extrabold">{t('frontDesk.visits.handovers')}</h3>
          <ul className="grid gap-2">
            {detail.handovers.map((h) => (
              <li
                key={`${h.kind}-${h.occurredAt}`}
                className="rounded-lg bg-surface p-3 text-sm shadow-card"
              >
                <strong>{t(`frontDesk.visits.${h.kind}`)}</strong> · {h.name}
                {h.phone ? ` · ${h.phone}` : ''}
                {h.nationalIdMasked ? (
                  <>
                    {' · '}
                    {t('frontDesk.visits.nationalId')}: <span>{h.nationalIdMasked}</span>
                  </>
                ) : null}
                <p className="text-xs text-ink-2">
                  {formatInstant(h.occurredAt, i18n.language)} · {t('frontDesk.visits.by')}:{' '}
                  {h.staffName}
                </p>
              </li>
            ))}
          </ul>
          <WorkSection visitId={visitId} visitStatus={detail.visit.status} />
          <h3 className="text-sm font-extrabold">{t('frontDesk.visits.timeline')}</h3>
          <Timeline entries={detail.timeline} label={t('frontDesk.visits.timeline')} />
        </>
      ) : null}
    </section>
  );
}

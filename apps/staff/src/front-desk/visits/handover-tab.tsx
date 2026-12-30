import type { VisitDetailView } from '@ge/api-client';
import { useTranslation } from 'react-i18next';
import { formatInstant } from '../../time/local-time.js';

/** Handover list; the close and cancel forms join it in the next task. */
export function HandoverTab({ detail }: { detail: VisitDetailView }) {
  const { t, i18n } = useTranslation();
  return (
    <div className="grid gap-2">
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
    </div>
  );
}

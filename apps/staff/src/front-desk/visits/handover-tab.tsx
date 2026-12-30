import type { VisitDetailView } from '@ge/api-client';
import { useTranslation } from 'react-i18next';
import { useState } from 'react';
import { useSession } from '../../auth/use-session.js';
import { formatInstant } from '../../time/local-time.js';
import { CancelForm } from './closure/cancel-form.js';
import { CloseForm } from './closure/close-form.js';
import { useVisitEditable } from './visit-header.js';

type Mode = 'close' | 'cancel';

/** Handover list, then the close and cancel forms (or why they are unavailable). */
export function HandoverTab({
  detail,
  onClosed,
}: {
  detail: VisitDetailView;
  onClosed: (message: 'closed' | 'canceled') => void;
}) {
  const { t, i18n } = useTranslation();
  const { session } = useSession();
  const editable = useVisitEditable(detail.visit);
  const granted = session?.permissions ?? [];
  const canClose = granted.includes('visit.close');
  const canCancel = granted.includes('visit.cancel');
  const [chosen, setChosen] = useState<Mode>('close');
  const mode: Mode = chosen === 'close' && !canClose && canCancel ? 'cancel' : chosen;
  const modes: { id: Mode; allowed: boolean }[] = [
    { id: 'close', allowed: canClose },
    { id: 'cancel', allowed: canCancel },
  ];
  return (
    <div className="grid gap-3">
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
      {!editable ? (
        <p role="note" className="rounded-md bg-warn-bg text-warn-ink p-2 text-sm font-bold">
          {t('closure.locked')}
        </p>
      ) : !canClose && !canCancel ? (
        <p role="note" className="rounded-md bg-warn-bg text-warn-ink p-2 text-sm font-bold">
          {t('closure.noPermission')}
        </p>
      ) : (
        <div className="grid gap-3">
          <div className="flex gap-2">
            {modes
              .filter((m) => m.allowed)
              .map((m) => (
                <button
                  key={m.id}
                  type="button"
                  aria-pressed={mode === m.id}
                  onClick={() => setChosen(m.id)}
                  className={`rounded-full px-3 py-1 text-sm font-bold ${mode === m.id ? 'bg-brand text-white' : 'bg-surface-soft text-ink-2'}`}
                >
                  {t(m.id === 'close' ? 'closure.modeClose' : 'closure.modeCancel')}
                </button>
              ))}
          </div>
          {mode === 'close' ? (
            <CloseForm detail={detail} onDone={() => onClosed('closed')} />
          ) : (
            <CancelForm detail={detail} onDone={() => onClosed('canceled')} />
          )}
        </div>
      )}
    </div>
  );
}

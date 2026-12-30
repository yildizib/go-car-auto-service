import type { ChecklistItemStatus, ChecklistItemView } from '@ge/api-client';
import { Button, StatusBadge, TextField } from '@ge/ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { formatInstant } from '../../../time/local-time.js';
import { pickLabel } from './use-work-error.js';

const STATES: ChecklistItemStatus[] = ['pending', 'done', 'not_applicable'];

/** One checklist item: three state buttons (when editable) and the reason for "not applicable". */
export function ChecklistItemRow({
  item,
  editable,
  pending,
  onSet,
}: {
  item: ChecklistItemView;
  editable: boolean;
  pending: boolean;
  onSet: (status: ChecklistItemStatus, reason?: string) => void;
}) {
  const { t, i18n } = useTranslation();
  const [asking, setAsking] = useState(false);
  const [reason, setReason] = useState('');
  const label = pickLabel(item.labels, i18n.language);
  const choose = (status: ChecklistItemStatus) => {
    if (status === 'not_applicable') {
      setAsking(true);
      return;
    }
    setAsking(false);
    onSet(status);
  };
  return (
    <li>
      <div role="group" aria-label={label} className="grid gap-1.5 rounded-md bg-bg p-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-sm font-semibold">{label}</span>
          {editable ? (
            <div className="flex gap-1.5">
              {STATES.map((state) => (
                <Button
                  key={state}
                  size="sm"
                  variant={item.status === state ? 'primary' : 'ghost'}
                  aria-pressed={item.status === state}
                  disabled={pending}
                  onClick={() => choose(state)}
                >
                  {t(`work.status.${state}`)}
                </Button>
              ))}
            </div>
          ) : (
            <StatusBadge tone={item.status === 'done' ? 'ok' : 'info'}>
              {t(`work.status.${item.status}`)}
            </StatusBadge>
          )}
        </div>
        {item.status === 'not_applicable' && item.reason ? (
          <p className="text-xs text-ink-2">{t('work.reasonShown', { reason: item.reason })}</p>
        ) : null}
        <p className="text-xs text-ink-2">
          {item.updatedBy} · {formatInstant(item.updatedAt, i18n.language)}
        </p>
        {editable && asking ? (
          <div className="grid gap-2">
            <TextField
              label={t('work.reason')}
              value={reason}
              maxLength={500}
              onChange={(e) => setReason(e.target.value)}
            />
            <Button
              size="sm"
              disabled={pending || reason.trim() === ''}
              onClick={() => {
                onSet('not_applicable', reason.trim());
                setAsking(false);
                setReason('');
              }}
            >
              {t('work.saveReason')}
            </Button>
          </div>
        ) : null}
      </div>
    </li>
  );
}

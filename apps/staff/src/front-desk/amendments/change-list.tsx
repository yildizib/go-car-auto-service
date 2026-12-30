import { Button } from '@ge/ui';
import { useTranslation } from 'react-i18next';

export interface Change {
  label: string;
  before: string | null;
  after: string;
}

/** The old and new value of every changed field, before the amendment is saved. */
export function ChangeList({ changes }: { changes: Change[] }) {
  const { t } = useTranslation();
  if (changes.length === 0) return null;
  return (
    <ul aria-label={t('amendments.changes')} className="grid gap-1 rounded-md bg-surface-soft p-2">
      {changes.map((c) => (
        <li key={c.label} className="text-sm">
          {`${c.label}: ${c.before ?? t('amendments.none')} → ${c.after}`}
        </li>
      ))}
    </ul>
  );
}

/** Shared reason box, error line and submit button of both forms. */
export function ReasonFooter({
  reason,
  onReason,
  error,
  ready,
  pending,
}: {
  reason: string;
  onReason: (value: string) => void;
  error: string | null;
  ready: boolean;
  pending: boolean;
}) {
  const { t } = useTranslation();
  return (
    <>
      <label className="grid gap-1 text-xs font-bold text-ink-2">
        {t('amendments.reason')}
        <textarea
          className="min-h-16 rounded-md border border-line bg-surface p-2 text-sm font-normal text-ink"
          maxLength={500}
          value={reason}
          onChange={(e) => onReason(e.target.value)}
        />
      </label>
      {error ? (
        <p role="alert" className="text-sm font-bold text-err-ink">
          {error}
        </p>
      ) : null}
      <Submit disabled={!ready || reason.trim() === '' || pending} />
    </>
  );
}

function Submit({ disabled }: { disabled: boolean }) {
  const { t } = useTranslation();
  return (
    <Button type="submit" variant="accent" disabled={disabled}>
      {t('amendments.submit')}
    </Button>
  );
}

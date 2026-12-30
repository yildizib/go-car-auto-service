import { Button, TextField } from '@ge/ui';
import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { localDayRangeUtc } from '../time/local-time.js';

/** What the filter form edits, as the user typed it (local days, not instants). */
export interface AuditFilterDraft {
  fromDay: string;
  toDay: string;
  action: string;
  record: string;
}

export const EMPTY_DRAFT: AuditFilterDraft = { fromDay: '', toDay: '', action: '', record: '' };

/** Query parameters: local days become the UTC range `[from, to)`; empty fields are left out. */
export function toQuery(draft: AuditFilterDraft, actorId: string | null) {
  return {
    ...(draft.fromDay ? { from: localDayRangeUtc(draft.fromDay).from } : {}),
    ...(draft.toDay ? { to: localDayRangeUtc(draft.toDay).to } : {}),
    ...(draft.action.trim() ? { action: draft.action.trim() } : {}),
    ...(draft.record.trim() ? { subjectId: draft.record.trim() } : {}),
    ...(actorId ? { actorId } : {}),
  };
}

export function AuditFilters({
  onApply,
  actorActive,
  onClearActor,
}: {
  onApply: (draft: AuditFilterDraft) => void;
  actorActive: boolean;
  onClearActor: () => void;
}) {
  const { t } = useTranslation();
  const [draft, setDraft] = useState(EMPTY_DRAFT);
  const set = (key: keyof AuditFilterDraft) => (e: { target: { value: string } }) =>
    setDraft({ ...draft, [key]: e.target.value });

  function submit(event: FormEvent) {
    event.preventDefault();
    onApply(draft);
  }

  return (
    <form
      onSubmit={submit}
      aria-label={t('audit.filters.label')}
      className="grid gap-2 rounded-lg bg-surface p-3 shadow-card sm:grid-cols-2"
    >
      <TextField
        type="date"
        label={t('audit.filters.from')}
        value={draft.fromDay}
        onChange={set('fromDay')}
      />
      <TextField
        type="date"
        label={t('audit.filters.to')}
        value={draft.toDay}
        onChange={set('toDay')}
      />
      <TextField label={t('audit.filters.action')} value={draft.action} onChange={set('action')} />
      <TextField label={t('audit.filters.record')} value={draft.record} onChange={set('record')} />
      <div className="flex flex-wrap items-center gap-2 sm:col-span-2">
        <Button type="submit" variant="accent" size="sm">
          {t('audit.filters.apply')}
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={() => {
            setDraft(EMPTY_DRAFT);
            onApply(EMPTY_DRAFT);
          }}
        >
          {t('audit.filters.reset')}
        </Button>
        {actorActive ? (
          <Button type="button" variant="soft" size="sm" onClick={onClearActor}>
            {t('audit.clearActor')}
          </Button>
        ) : null}
      </div>
    </form>
  );
}

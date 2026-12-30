import { useCreateOperation, useGetTemplateSuggestions } from '@ge/api-client';
import type { TemplateSuggestionEntry } from '@ge/api-client';
import { Button, StatusBadge, TextField } from '@ge/ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { pickLabel, useWorkErrorMessage } from './use-work-error.js';

type Mode = 'choose' | 'maintenance' | 'free';

/** Chooser for a new operation: a maintenance template (suggested first, then confirm) or free work. */
export function AddOperation({
  visitId,
  canMaintenance,
  onDone,
  onClose,
}: {
  visitId: string;
  canMaintenance: boolean;
  onDone: () => void;
  onClose: () => void;
}) {
  const { t, i18n } = useTranslation();
  const message = useWorkErrorMessage();
  const [mode, setMode] = useState<Mode>('choose');
  const [picked, setPicked] = useState<TemplateSuggestionEntry | null>(null);
  const [note, setNote] = useState('');
  const [title, setTitle] = useState('');
  const [freeNote, setFreeNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const suggestions = useGetTemplateSuggestions(visitId, {
    query: { enabled: mode === 'maintenance' },
  });
  const create = useCreateOperation({ mutation: { gcTime: 0 } });
  const submit = (data: Parameters<typeof create.mutate>[0]['data']) => {
    setError(null);
    create.mutate(
      { id: visitId, data },
      {
        onSuccess: () => {
          onDone();
          onClose();
        },
        onError: (e) => {
          setError(message(e));
          onDone();
        },
      },
    );
  };
  const entries = suggestions.data
    ? [
        ...(suggestions.data.suggested ? [suggestions.data.suggested] : []),
        ...suggestions.data.others,
      ]
    : [];

  return (
    <div
      role="region"
      aria-label={t('work.add')}
      className="grid gap-2 rounded-lg bg-surface p-3 shadow-card"
    >
      {mode === 'choose' ? (
        <div className="flex flex-wrap gap-2">
          {canMaintenance ? (
            <Button size="sm" onClick={() => setMode('maintenance')}>
              {t('work.kindMaintenance')}
            </Button>
          ) : null}
          <Button size="sm" variant="soft" onClick={() => setMode('free')}>
            {t('work.kindFree')}
          </Button>
          <Button size="sm" variant="ghost" onClick={onClose}>
            {t('work.cancel')}
          </Button>
        </div>
      ) : null}

      {mode === 'maintenance' && !picked ? (
        <div className="grid gap-2">
          <strong className="text-sm">{t('work.templates')}</strong>
          {suggestions.isPending ? <p className="text-sm">{t('work.loading')}</p> : null}
          {suggestions.data && entries.length === 0 ? (
            <p className="text-sm">{t('work.noTemplates')}</p>
          ) : null}
          <ul className="grid gap-1.5">
            {entries.map((entry) => {
              const isSuggested = suggestions.data?.suggested?.revisionId === entry.revisionId;
              return (
                <li key={entry.revisionId}>
                  <Button
                    variant="ghost"
                    className="w-full justify-between"
                    onClick={() => setPicked(entry)}
                  >
                    <span>{pickLabel(entry.titles, i18n.language)}</span>
                    <span className="flex items-center gap-2 text-xs font-normal">
                      {isSuggested ? (
                        <StatusBadge tone="ok">{t('work.suggested')}</StatusBadge>
                      ) : null}
                      {t('work.itemsCount', { count: entry.itemCount })}
                    </span>
                  </Button>
                </li>
              );
            })}
          </ul>
          <Button size="sm" variant="ghost" onClick={onClose}>
            {t('work.cancel')}
          </Button>
        </div>
      ) : null}

      {mode === 'maintenance' && picked ? (
        <div className="grid gap-2">
          <strong className="text-sm">
            {t('work.addTemplate', { title: pickLabel(picked.titles, i18n.language) })}
          </strong>
          <label className="grid gap-1 text-xs font-bold text-ink-2">
            {t('work.noteOptional')}
            <textarea
              className="min-h-16 rounded-md border border-line bg-surface p-2 text-sm font-normal text-ink"
              maxLength={4000}
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </label>
          <div className="flex gap-2">
            <Button
              size="sm"
              disabled={create.isPending}
              onClick={() =>
                submit({
                  kind: 'maintenance',
                  templateRevisionId: picked.revisionId,
                  ...(note.trim() === '' ? {} : { note: note.trim() }),
                })
              }
            >
              {t('work.confirm')}
            </Button>
            <Button size="sm" variant="soft" onClick={() => setPicked(null)}>
              {t('work.cancel')}
            </Button>
          </div>
        </div>
      ) : null}

      {mode === 'free' ? (
        <form
          className="grid gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            submit({ kind: 'free', title: title.trim(), note: freeNote.trim() });
          }}
        >
          <TextField
            label={t('work.titleField')}
            value={title}
            maxLength={200}
            onChange={(e) => setTitle(e.target.value)}
          />
          <label className="grid gap-1 text-xs font-bold text-ink-2">
            {t('work.note')}
            <textarea
              className="min-h-16 rounded-md border border-line bg-surface p-2 text-sm font-normal text-ink"
              maxLength={4000}
              value={freeNote}
              onChange={(e) => setFreeNote(e.target.value)}
            />
          </label>
          <div className="flex gap-2">
            <Button
              type="submit"
              size="sm"
              disabled={create.isPending || title.trim() === '' || freeNote.trim() === ''}
            >
              {t('work.create')}
            </Button>
            <Button size="sm" variant="soft" onClick={onClose}>
              {t('work.cancel')}
            </Button>
          </div>
        </form>
      ) : null}
      {error ? (
        <p role="alert" className="text-xs font-semibold text-err-ink">
          {error}
        </p>
      ) : null}
    </div>
  );
}

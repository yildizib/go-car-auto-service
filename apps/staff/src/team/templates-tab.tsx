import { useListTemplates } from '@ge/api-client';
import { Button, StatusBadge } from '@ge/ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { TemplateEditor } from './template-editor.js';

/** Sentinel for the create form; real ids are UUIDs. */
const NEW = 'new';

export function TemplatesTab() {
  const { t } = useTranslation();
  const [status, setStatus] = useState<'active' | 'archived'>('active');
  const [editing, setEditing] = useState<string | null>(null);
  const list = useListTemplates({ status });

  if (editing) {
    return (
      <TemplateEditor
        templateId={editing === NEW ? null : editing}
        onDone={() => setEditing(null)}
      />
    );
  }
  return (
    <div className="grid gap-3">
      <div className="flex flex-wrap gap-2">
        <Button size="sm" onClick={() => setEditing(NEW)}>
          {t('templates.add')}
        </Button>
        {(['active', 'archived'] as const).map((s) => (
          <Button
            key={s}
            variant={status === s ? 'primary' : 'soft'}
            size="sm"
            aria-pressed={status === s}
            onClick={() => setStatus(s)}
          >
            {t(s === 'active' ? 'templates.filterActive' : 'templates.filterArchived')}
          </Button>
        ))}
      </div>
      {list.isPending ? <p className="text-sm">{t('team.loading')}</p> : null}
      {list.data?.length === 0 ? <p className="text-sm">{t('templates.empty')}</p> : null}
      <ul className="grid gap-2">
        {list.data?.map((entry) => (
          <li key={entry.id} className="rounded-lg bg-surface p-3 shadow-card">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <strong>{entry.code}</strong>
              <span className="flex gap-2">
                {entry.hasDraft ? (
                  <StatusBadge tone="warn">{t('templates.hasDraft')}</StatusBadge>
                ) : null}
                {entry.latestPublished ? (
                  <StatusBadge tone="ok">
                    {t('templates.revision', { n: entry.latestPublished.revisionNo })}
                  </StatusBadge>
                ) : null}
              </span>
            </div>
            <div className="mt-2">
              <Button
                variant="soft"
                size="sm"
                aria-label={`${t('templates.open')} ${entry.code}`}
                onClick={() => setEditing(entry.id)}
              >
                {t('templates.open')}
              </Button>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

import {
  getGetTemplateQueryKey,
  getListTemplatesQueryKey,
  useArchiveTemplate,
  useCreateTemplate,
  useCreateTemplateDraft,
  useDiscardTemplateDraft,
  usePublishTemplateRevision,
  useRestoreTemplate,
  useUpdateTemplateDraft,
  useGetTemplate,
  type TemplateRevisionView,
  type TemplateView,
} from '@ge/api-client';
import { Button, StatusBadge, TextField } from '@ge/ui';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  EMPTY_CONTENT,
  isComplete,
  TemplateFields,
  toRequest,
  type ContentDraft,
} from './template-fields.js';
import { useTemplateErrorMessage } from './use-template-error.js';

const draftOf = (r: TemplateRevisionView): ContentDraft => ({
  titleTr: r.titleTr,
  titleEn: r.titleEn,
  titleEs: r.titleEs,
  suggestAtKm: r.suggestAtKm === null ? '' : String(r.suggestAtKm),
  items: r.items.map(({ labelTr, labelEn, labelEs }) => ({ labelTr, labelEn, labelEs })),
});

type Props = { templateId: string | null; onDone: () => void };

export function TemplateEditor({ templateId, onDone }: Props) {
  const { t } = useTranslation();
  const query = useGetTemplate(templateId ?? '', { query: { enabled: templateId !== null } });
  return (
    <div className="grid gap-3">
      <div>
        <Button variant="soft" size="sm" onClick={onDone}>
          {t('templates.back')}
        </Button>
      </div>
      {templateId === null ? <CreateForm onDone={onDone} /> : null}
      {templateId !== null && query.isPending ? (
        <p className="text-sm">{t('team.loading')}</p>
      ) : null}
      {query.data ? <Existing view={query.data} /> : null}
    </div>
  );
}

function CreateForm({ onDone }: { onDone: () => void }) {
  const { t } = useTranslation();
  const errorMessage = useTemplateErrorMessage();
  const queryClient = useQueryClient();
  const [code, setCode] = useState('');
  const [content, setContent] = useState<ContentDraft>(EMPTY_CONTENT);
  const create = useCreateTemplate({
    mutation: {
      onSuccess: () => {
        void queryClient.invalidateQueries({ queryKey: getListTemplatesQueryKey() });
        onDone();
      },
    },
  });
  return (
    <form
      noValidate
      className="grid gap-3 rounded-lg bg-surface p-4 shadow-card"
      onSubmit={(e) => {
        e.preventDefault();
        create.mutate({ data: { code: code.trim(), content: toRequest(content) } });
      }}
    >
      {create.error ? (
        <p role="alert" className="text-sm font-semibold text-err-ink">
          {errorMessage(create.error)}
        </p>
      ) : null}
      <TextField
        label={t('templates.code')}
        value={code}
        onChange={(e) => setCode(e.target.value)}
      />
      <TemplateFields value={content} onChange={setContent} />
      <div>
        <Button type="submit" size="sm" disabled={create.isPending}>
          {t('templates.saveDraft')}
        </Button>
      </div>
    </form>
  );
}

function Existing({ view }: { view: TemplateView }) {
  const { t } = useTranslation();
  const errorMessage = useTemplateErrorMessage();
  const queryClient = useQueryClient();
  const draft = view.revisions.find((r) => r.publishedAt === null);
  const latest = view.revisions[0];
  const archived = view.status === 'archived';
  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: getGetTemplateQueryKey(view.id) });
    void queryClient.invalidateQueries({ queryKey: getListTemplatesQueryKey() });
  };
  const opts = { mutation: { onSuccess: refresh } };
  const newDraft = useCreateTemplateDraft(opts);
  const discard = useDiscardTemplateDraft(opts);
  const archive = useArchiveTemplate(opts);
  const restore = useRestoreTemplate(opts);
  const failure = newDraft.error ?? discard.error ?? archive.error ?? restore.error;

  return (
    <section className="grid gap-3" aria-label={view.code}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <strong>{view.code}</strong>
        <StatusBadge tone={archived ? 'warn' : 'ok'}>
          {t(archived ? 'templates.archived' : 'templates.published')}
        </StatusBadge>
      </div>
      {failure ? (
        <p role="alert" className="text-sm font-semibold text-err-ink">
          {errorMessage(failure)}
        </p>
      ) : null}
      {draft && !archived ? (
        <DraftForm
          key={`${draft.id}:${draft.version}`}
          templateId={view.id}
          draft={draft}
          onChanged={refresh}
        />
      ) : latest ? (
        <ReadOnly revision={latest} />
      ) : null}
      <div className="flex flex-wrap gap-2">
        {!draft && !archived ? (
          <Button size="sm" onClick={() => newDraft.mutate({ id: view.id })}>
            {t('templates.newDraft')}
          </Button>
        ) : null}
        {draft && !archived ? (
          <Button
            variant="soft"
            size="sm"
            onClick={() => discard.mutate({ id: view.id, revisionId: draft.id })}
          >
            {t('templates.discardDraft')}
          </Button>
        ) : null}
        {archived ? (
          <Button
            variant="soft"
            size="sm"
            onClick={() => restore.mutate({ id: view.id, data: { version: view.version } })}
          >
            {t('templates.restore')}
          </Button>
        ) : (
          <Button
            variant="soft"
            size="sm"
            onClick={() => archive.mutate({ id: view.id, data: { version: view.version } })}
          >
            {t('templates.archive')}
          </Button>
        )}
      </div>
    </section>
  );
}

function ReadOnly({ revision }: { revision: TemplateRevisionView }) {
  const { t } = useTranslation();
  return (
    <div className="grid gap-2 rounded-lg bg-surface p-4 shadow-card">
      <p className="text-sm font-semibold text-ink-2">{t('templates.readOnly')}</p>
      <p className="text-xs font-bold text-ink-2">
        {t('templates.revision', { n: revision.revisionNo })}
      </p>
      <p>
        {revision.titleTr} · {revision.titleEn} · {revision.titleEs}
      </p>
      <ol className="list-decimal pl-5 text-sm">
        {revision.items.map((i) => (
          <li key={i.id}>
            {i.labelTr} · {i.labelEn} · {i.labelEs}
          </li>
        ))}
      </ol>
    </div>
  );
}

type DraftProps = { templateId: string; draft: TemplateRevisionView; onChanged: () => void };

function DraftForm({ templateId, draft, onChanged }: DraftProps) {
  const { t } = useTranslation();
  const errorMessage = useTemplateErrorMessage();
  const [content, setContent] = useState<ContentDraft>(draftOf(draft));
  const [confirming, setConfirming] = useState(false);
  const update = useUpdateTemplateDraft({ mutation: { onSuccess: onChanged } });
  const publish = usePublishTemplateRevision({ mutation: { onSuccess: onChanged } });
  const complete = isComplete(content);
  const failure = update.error ?? publish.error;
  const ids = { id: templateId, revisionId: draft.id };

  const save = () =>
    update.mutate({ ...ids, data: { version: draft.version, content: toRequest(content) } });
  const confirmPublish = () => {
    setConfirming(false);
    update.mutate(
      { ...ids, data: { version: draft.version, content: toRequest(content) } },
      { onSuccess: (saved) => publish.mutate({ ...ids, data: { version: saved.version } }) },
    );
  };

  return (
    <div className="grid gap-3 rounded-lg bg-surface p-4 shadow-card">
      <p className="text-xs font-bold text-ink-2">
        {t('templates.revision', { n: draft.revisionNo })} · {t('templates.draft')}
      </p>
      {failure ? (
        <p role="alert" className="text-sm font-semibold text-err-ink">
          {errorMessage(failure)}
        </p>
      ) : null}
      <TemplateFields value={content} onChange={setContent} />
      {complete ? null : <p className="text-xs text-ink-2">{t('templates.incomplete')}</p>}
      <div className="flex flex-wrap gap-2">
        <Button size="sm" disabled={update.isPending} onClick={save}>
          {t('templates.saveDraft')}
        </Button>
        <Button
          size="sm"
          disabled={!complete || update.isPending || publish.isPending}
          onClick={() => setConfirming(true)}
        >
          {t('templates.publish')}
        </Button>
      </div>
      {confirming ? (
        <div
          role="dialog"
          aria-label={t('templates.confirmTitle')}
          className="grid gap-2 rounded-md bg-bg p-3"
        >
          <strong>{t('templates.confirmTitle')}</strong>
          <p className="text-sm">{t('templates.confirmBody')}</p>
          <div className="flex gap-2">
            <Button size="sm" onClick={confirmPublish}>
              {t('templates.confirm')}
            </Button>
            <Button variant="soft" size="sm" onClick={() => setConfirming(false)}>
              {t('templates.cancel')}
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

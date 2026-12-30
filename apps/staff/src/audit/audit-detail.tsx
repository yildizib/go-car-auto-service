import { useGetAuditEvent } from '@ge/api-client';
import { Button } from '@ge/ui';
import { useTranslation } from 'react-i18next';
import { formatInstant } from '../time/local-time.js';

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid gap-0.5">
      <dt className="text-xs font-bold text-ink-2">{label}</dt>
      <dd className="break-words text-sm font-bold">{children}</dd>
    </div>
  );
}

const pretty = (value: unknown) => JSON.stringify(value, null, 2);

/** One audit event in full: actor, record, before and after, reason and request id. */
export function AuditDetail({ id, onActor }: { id: string; onActor: (actorId: string) => void }) {
  const { t, i18n } = useTranslation();
  const result = useGetAuditEvent(id);
  const e = result.data;
  const none = t('audit.noValue');
  return (
    <section
      aria-label={t('audit.detail')}
      className="grid content-start gap-3 rounded-lg bg-surface p-4 shadow-card"
    >
      {result.isPending ? <p className="text-sm">{t('audit.loading')}</p> : null}
      {result.isError ? (
        <p role="alert" className="text-sm font-bold text-err-ink">
          {t('audit.error')}
        </p>
      ) : null}
      {e ? (
        <>
          <h2 className="text-lg font-extrabold">{e.action}</h2>
          <dl className="grid gap-2">
            <Row label={t('audit.time')}>{formatInstant(e.occurredAt, i18n.language)}</Row>
            <Row label={t('audit.actor')}>{e.actorName ?? e.actorUserId ?? none}</Row>
            <Row label={t('audit.subject')}>
              {e.subjectType ? `${e.subjectType} · ${e.subjectId ?? ''}` : none}
            </Row>
            <Row label={t('audit.before')}>
              <pre className="whitespace-pre-wrap font-mono text-xs">
                {e.before === null ? none : pretty(e.before)}
              </pre>
            </Row>
            <Row label={t('audit.after')}>
              <pre className="whitespace-pre-wrap font-mono text-xs">
                {e.after === null ? none : pretty(e.after)}
              </pre>
            </Row>
            <Row label={t('audit.reason')}>{e.reason ?? none}</Row>
            <Row label={t('audit.requestId')}>{e.requestId ?? none}</Row>
          </dl>
          {e.actorUserId ? (
            <Button
              size="sm"
              variant="ghost"
              onClick={() => (e.actorUserId ? onActor(e.actorUserId) : undefined)}
            >
              {t('audit.byActor')}
            </Button>
          ) : null}
        </>
      ) : null}
    </section>
  );
}

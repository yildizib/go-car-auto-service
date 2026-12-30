import { getListAuditQueryKey, listAudit, type AuditEventView } from '@ge/api-client';
import { Button } from '@ge/ui';
import { useInfiniteQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSession } from '../auth/use-session.js';
import { useWideScreen } from '../layout/use-wide-screen.js';
import { formatInstant } from '../time/local-time.js';
import { AuditDetail } from './audit-detail.js';
import { AuditFilters, EMPTY_DRAFT, toQuery, type AuditFilterDraft } from './audit-filters.js';

/** Audit trail: list on the left, detail on the right on wide screens; list then detail otherwise. */
export function AuditPage() {
  const { t } = useTranslation();
  const { session } = useSession();
  const allowed = (session?.permissions ?? []).includes('audit.read');
  return (
    <section className="grid gap-3" aria-label={t('audit.title')}>
      <div>
        <h2 className="text-xl font-extrabold">{t('audit.title')}</h2>
        <p className="text-sm text-ink-2">{t('audit.subtitle')}</p>
      </div>
      {allowed ? (
        <AuditBrowser />
      ) : (
        <p role="note" className="rounded-lg bg-warn-bg p-3 text-sm font-bold text-warn-ink">
          {t('audit.noPermission')}
        </p>
      )}
    </section>
  );
}

function AuditBrowser() {
  const { t, i18n } = useTranslation();
  const wide = useWideScreen();
  const [draft, setDraft] = useState<AuditFilterDraft>(EMPTY_DRAFT);
  const [actorId, setActorId] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const filters = toQuery(draft, actorId);
  const query = useInfiniteQuery({
    queryKey: [...getListAuditQueryKey(filters), 'pages'],
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) =>
      listAudit({ ...filters, ...(pageParam ? { cursor: pageParam } : {}) }),
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
  const items: AuditEventView[] = query.data?.pages.flatMap((p) => p.items) ?? [];
  const showDetail = selected !== null;

  const list = (
    <div className="grid content-start gap-2" aria-label={t('audit.list')} role="group">
      {query.isPending ? <p className="text-sm">{t('audit.loading')}</p> : null}
      {query.isError ? (
        <p role="alert" className="text-sm font-bold text-err-ink">
          {t('audit.error')}
        </p>
      ) : null}
      {query.isSuccess && items.length === 0 ? (
        <p className="rounded-lg bg-surface-soft p-3 text-sm">{t('audit.empty')}</p>
      ) : null}
      {items.map((item) => (
        <button
          key={item.id}
          type="button"
          aria-pressed={selected === item.id}
          onClick={() => setSelected(item.id)}
          className={`grid gap-0.5 rounded-lg border p-3 text-left ${
            selected === item.id ? 'border-brand bg-brand/5' : 'border-line bg-surface'
          }`}
        >
          <span className="flex flex-wrap items-baseline justify-between gap-2">
            <strong className="text-sm">{item.action}</strong>
            <span className="text-xs text-ink-2">
              {formatInstant(item.occurredAt, i18n.language)}
            </span>
          </span>
          <span className="text-xs text-ink-2">
            {[item.actorName, item.subjectType].filter(Boolean).join(' · ')}
          </span>
        </button>
      ))}
      {query.hasNextPage ? (
        <Button
          variant="soft"
          size="sm"
          disabled={query.isFetchingNextPage}
          onClick={() => void query.fetchNextPage()}
        >
          {t('audit.loadMore')}
        </Button>
      ) : null}
    </div>
  );

  const detail = selected ? (
    <AuditDetail
      id={selected}
      onActor={(id) => {
        setActorId(id);
        setSelected(null);
      }}
    />
  ) : null;

  return (
    <div className="grid gap-3">
      <AuditFilters
        onApply={(next) => {
          setDraft(next);
          setSelected(null);
        }}
        actorActive={actorId !== null}
        onClearActor={() => setActorId(null)}
      />
      {wide ? (
        <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] items-start gap-3">
          {list}
          {detail}
        </div>
      ) : showDetail ? (
        <div className="grid gap-3">
          <Button variant="ghost" size="sm" onClick={() => setSelected(null)}>
            {t('audit.back')}
          </Button>
          {detail}
        </div>
      ) : (
        list
      )}
    </div>
  );
}

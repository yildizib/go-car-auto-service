import {
  getListSupportSessionsQueryKey,
  useEndSupportSession,
  useGetSupportTenant,
  useListSupportAudit,
  useListSupportLocations,
  useListSupportSessions,
  useListSupportUsers,
  useListSupportVisits,
} from '@ge/api-client';
import { useQueryClient } from '@tanstack/react-query';
import { createRoute } from '@tanstack/react-router';
import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { codeOf } from '../auth/error-message.js';
import { SessionBanner } from '../support/session-banner.js';
import { useCountdown } from '../support/use-countdown.js';
import { authedRoute } from './authed.js';

const TABS = ['overview', 'locations', 'users', 'visits', 'audit'] as const;
type Tab = (typeof TABS)[number];
const DAY_MS = 86_400_000;

function ReadState({
  query,
  children,
}: {
  query: { isPending: boolean; isError: boolean; error: unknown };
  children: ReactNode;
}) {
  const { t } = useTranslation();
  if (query.isError) {
    return (
      <p role="alert" className="text-sm font-semibold text-err-ink">
        {codeOf(query.error) === 'support_session_inactive'
          ? t('admin.support.error.inactive')
          : t('auth.errors.generic')}
      </p>
    );
  }
  if (query.isPending) return <p className="text-sm">{t('auth.loading')}</p>;
  return <>{children}</>;
}

const Row = ({ children }: { children: ReactNode }) => (
  <li className="rounded-lg bg-surface p-3 text-sm shadow-card">{children}</li>
);

function Overview({ sessionId }: { sessionId: string }) {
  const { t } = useTranslation();
  const q = useGetSupportTenant(sessionId);
  return (
    <ReadState query={q}>
      {q.data ? (
        <div className="grid gap-1 rounded-lg bg-surface p-3 text-sm shadow-card">
          <strong>{q.data.name}</strong>
          <span>{`${t('admin.tenants.locations')}: ${q.data.locationCount}`}</span>
          <span>{`${t('admin.tenants.users')}: ${q.data.activeUserCount}`}</span>
          <span>{`${t('admin.tenants.created')}: ${new Date(q.data.createdAt).toLocaleDateString()}`}</span>
        </div>
      ) : null}
    </ReadState>
  );
}

function Locations({ sessionId }: { sessionId: string }) {
  const q = useListSupportLocations(sessionId);
  return (
    <ReadState query={q}>
      <ul className="grid gap-2">
        {q.data?.map((l) => (
          <Row key={l.id}>
            <strong>{l.name}</strong> · {l.timeZone} · {l.status}
          </Row>
        ))}
      </ul>
    </ReadState>
  );
}

function Users({ sessionId }: { sessionId: string }) {
  const q = useListSupportUsers(sessionId);
  return (
    <ReadState query={q}>
      <ul className="grid gap-2">
        {q.data?.map((u) => (
          <Row key={u.membershipId}>
            <strong>{u.displayName}</strong> · {u.loginName} · {u.status}
          </Row>
        ))}
      </ul>
    </ReadState>
  );
}

function Visits({ sessionId }: { sessionId: string }) {
  // The window is fixed when the tab opens so the query key stays stable.
  const [range] = useState(() => {
    const now = Date.now();
    return { from: new Date(now - 30 * DAY_MS).toISOString(), to: new Date(now).toISOString() };
  });
  const q = useListSupportVisits(sessionId, range);
  return (
    <ReadState query={q}>
      <ul className="grid gap-2">
        {q.data?.map((v) => (
          <Row key={v.id}>
            <strong>{v.plate}</strong> · {v.customerName} · {v.status} ·{' '}
            {new Date(v.openedAt).toLocaleString()}
          </Row>
        ))}
      </ul>
    </ReadState>
  );
}

function Audit({ sessionId }: { sessionId: string }) {
  const q = useListSupportAudit(sessionId);
  return (
    <ReadState query={q}>
      <ul className="grid gap-2">
        {q.data?.items.map((e) => (
          <Row key={e.id}>
            <strong>{e.action}</strong> · {new Date(e.occurredAt).toLocaleString()}
            {e.actorName ? ` · ${e.actorName}` : ''}
          </Row>
        ))}
      </ul>
    </ReadState>
  );
}

const PANELS: Record<Tab, (props: { sessionId: string }) => ReactNode> = {
  overview: Overview,
  locations: Locations,
  users: Users,
  visits: Visits,
  audit: Audit,
};

function SupportSessionPage() {
  const { t } = useTranslation();
  const { sessionId } = supportSessionRoute.useParams();
  const queryClient = useQueryClient();
  const sessions = useListSupportSessions();
  const session = sessions.data?.find((s) => s.id === sessionId);
  const [tab, setTab] = useState<Tab>('overview');
  const end = useEndSupportSession({
    mutation: {
      onSuccess: () =>
        void queryClient.invalidateQueries({ queryKey: getListSupportSessionsQueryKey() }),
    },
  });
  const countdown = useCountdown(session?.expiresAt ?? new Date(0).toISOString());

  if (sessions.isPending) return <p className="text-sm">{t('auth.loading')}</p>;
  if (!session)
    return (
      <p role="alert" className="text-sm">
        {t('admin.support.error.inactive')}
      </p>
    );

  const live = session.state === 'active' && !countdown.expired;
  if (!live) {
    const message = session.state === 'ended' ? 'ended' : 'expired';
    return (
      <section className="grid gap-3" aria-label={session.tenantName}>
        <h2 className="text-xl font-extrabold">{session.tenantName}</h2>
        <p role="status" className="text-sm">
          {t(`admin.support.${message}`)}
        </p>
      </section>
    );
  }

  const Panel = PANELS[tab];
  return (
    <section className="grid gap-3" aria-label={session.tenantName}>
      <SessionBanner
        session={session}
        remainingMs={countdown.remainingMs}
        ending={end.isPending}
        onEnd={() => end.mutate({ id: session.id })}
      />
      <div role="tablist" className="flex flex-wrap gap-2">
        {TABS.map((name) => (
          <button
            key={name}
            type="button"
            role="tab"
            aria-selected={tab === name}
            onClick={() => setTab(name)}
            className={`rounded-md px-3 py-1.5 text-sm font-bold ${tab === name ? 'bg-brand text-white' : 'bg-surface-soft text-brand'}`}
          >
            {t(`admin.support.tabs.${name}`)}
          </button>
        ))}
      </div>
      <div role="tabpanel">
        <Panel sessionId={session.id} />
      </div>
    </section>
  );
}

export const supportSessionRoute = createRoute({
  getParentRoute: () => authedRoute,
  path: '/support/$sessionId',
  component: SupportSessionPage,
});

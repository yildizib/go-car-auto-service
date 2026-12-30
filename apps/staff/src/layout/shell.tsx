import { Button, HealthIndicator, LanguageSwitcher } from '@ge/ui';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { useSession } from '../auth/use-session.js';
import { LocationSwitcher } from './location-switcher.js';

const ADMIN_PERMISSIONS = ['user.manage', 'role.manage', 'location.manage', 'template.manage'];

type NavItem = {
  to: '/appointments' | '/customers' | '/visits' | '/team';
  label: string;
  anyOf: string[];
};
/** Shell links, each shown only when the session holds one of its permissions. */
const NAV: NavItem[] = [
  { to: '/appointments', label: 'frontDesk.nav.appointments', anyOf: ['appointment.read'] },
  { to: '/customers', label: 'frontDesk.nav.customers', anyOf: ['customer.read'] },
  { to: '/visits', label: 'frontDesk.nav.visits', anyOf: ['visit.read'] },
  { to: '/team', label: 'team.nav', anyOf: ADMIN_PERMISSIONS },
];

const GROUPS: { label: string; items: NavItem[] }[] = [
  { label: 'frontDesk.nav.groupOperations', items: NAV.slice(0, 3) },
  { label: 'frontDesk.nav.groupManagement', items: NAV.slice(3) },
];

export function Shell({ children }: { children: ReactNode }) {
  const { t } = useTranslation();
  const { session, logout } = useSession();
  const granted = session?.permissions ?? [];
  const allowed = (item: NavItem) => item.anyOf.some((a) => granted.some((p) => p === a));
  const groups = GROUPS.map((g) => ({ ...g, items: g.items.filter(allowed) })).filter(
    (g) => g.items.length > 0,
  );
  return (
    <div className="min-h-dvh bg-bg text-ink md:grid md:grid-cols-[14rem_1fr]">
      <aside className="bg-brand px-4 py-3 text-white md:min-h-dvh md:py-5">
        <h1 className="text-lg font-extrabold tracking-tight">{t('app.staffTitle')}</h1>
        {groups.length > 0 ? (
          <nav
            aria-label={t('frontDesk.nav.label')}
            className="mt-2 flex flex-wrap gap-x-4 gap-y-1 md:mt-6 md:grid md:gap-4"
          >
            {groups.map((group) => (
              <div key={group.label} className="flex flex-wrap items-center gap-2 md:grid md:gap-1">
                <p className="hidden text-xs font-bold uppercase tracking-wide text-white/60 md:block">
                  {t(group.label)}
                </p>
                {group.items.map((item) => (
                  <Link
                    key={item.to}
                    to={item.to}
                    className="rounded-md px-2 py-1 text-sm font-bold text-white/80 hover:text-white"
                    activeProps={{ className: 'bg-white/15 text-white', 'aria-current': 'page' }}
                  >
                    {t(item.label)}
                  </Link>
                ))}
              </div>
            ))}
          </nav>
        ) : null}
      </aside>
      <div className="min-w-0">
        <header className="flex flex-wrap items-center justify-end gap-2 border-b border-line bg-surface px-4 py-2">
          <LocationSwitcher />
          {session ? (
            <>
              <span className="text-sm">
                {t('auth.signedInAs', { name: session.user.loginName })}
              </span>
              <Button variant="soft" size="sm" onClick={() => void logout()}>
                {t('auth.logout')}
              </Button>
            </>
          ) : null}
          <HealthIndicator />
          <LanguageSwitcher />
        </header>
        <main className="mx-auto max-w-5xl p-4">{children}</main>
      </div>
    </div>
  );
}

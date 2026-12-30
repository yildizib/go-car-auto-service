import { Button, HealthIndicator, LanguageSwitcher } from '@ge/ui';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { useSession } from '../auth/use-session.js';
import { LocationSwitcher } from './location-switcher.js';
import { useWideScreen } from './use-wide-screen.js';

const ADMIN_PERMISSIONS = ['user.manage', 'role.manage', 'location.manage', 'template.manage'];

type NavItem = {
  to: '/appointments' | '/customers' | '/visits' | '/team' | '/audit';
  label: string;
  icon: string;
  anyOf: string[];
};
/** Shell links, each shown only when the session holds one of its permissions. */
const NAV: NavItem[] = [
  {
    to: '/appointments',
    label: 'frontDesk.nav.appointments',
    icon: '◷',
    anyOf: ['appointment.read'],
  },
  { to: '/customers', label: 'frontDesk.nav.customers', icon: '◍', anyOf: ['customer.read'] },
  { to: '/visits', label: 'frontDesk.nav.visits', icon: '⚙', anyOf: ['visit.read'] },
  { to: '/team', label: 'team.nav', icon: '⚑', anyOf: ADMIN_PERMISSIONS },
  { to: '/audit', label: 'audit.nav', icon: '≡', anyOf: ['audit.read'] },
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
  const wide = useWideScreen();
  const items = groups.flatMap((g) => g.items);
  return (
    <div
      className={
        wide ? 'min-h-dvh bg-bg text-ink grid grid-cols-[14rem_1fr]' : 'min-h-dvh bg-bg text-ink'
      }
    >
      {wide ? (
        <aside className="min-h-dvh bg-brand px-4 py-5 text-white">
          <h1 className="text-lg font-extrabold tracking-tight">{t('app.staffTitle')}</h1>
          {groups.length > 0 ? (
            <nav aria-label={t('frontDesk.nav.label')} className="mt-6 grid gap-4">
              {groups.map((group) => (
                <div key={group.label} className="grid gap-1">
                  <p className="text-xs font-bold uppercase tracking-wide text-white/60">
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
      ) : null}
      <div className="min-w-0">
        <header className="flex flex-wrap items-center justify-end gap-2 border-b border-line bg-surface px-4 py-2">
          {wide ? null : (
            <h1 className="mr-auto text-[15px] font-extrabold">{t('app.staffTitle')}</h1>
          )}
          <LocationSwitcher />
          {session ? (
            <>
              <span className="hidden text-sm min-[560px]:inline">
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
        <main className={wide ? 'mx-auto max-w-5xl p-4' : 'mx-auto max-w-5xl p-4 pb-24'}>
          {children}
        </main>
      </div>
      {wide || items.length === 0 ? null : (
        <nav
          aria-label={t('frontDesk.nav.bottomLabel')}
          className="fixed inset-x-0 bottom-0 z-40 flex justify-around border-t border-line bg-surface/95 px-2 pt-1.5 pb-[calc(0.375rem+env(safe-area-inset-bottom))] backdrop-blur"
        >
          {items.map((item) => (
            <Link
              key={item.to}
              to={item.to}
              className="flex min-w-14 flex-col items-center gap-0.5 rounded-xl px-2 py-1 text-[10.5px] font-bold text-ink-2"
              activeProps={{ className: 'bg-bg text-brand', 'aria-current': 'page' }}
            >
              <span aria-hidden="true" className="text-[17px] leading-tight">
                {item.icon}
              </span>
              {t(item.label)}
            </Link>
          ))}
        </nav>
      )}
    </div>
  );
}

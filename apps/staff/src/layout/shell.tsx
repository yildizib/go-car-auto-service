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

export function Shell({ children }: { children: ReactNode }) {
  const { t } = useTranslation();
  const { session, logout } = useSession();
  const granted = session?.permissions ?? [];
  const navItems = NAV.filter((item) => item.anyOf.some((a) => granted.some((p) => p === a)));
  return (
    <div className="min-h-dvh bg-bg text-ink">
      <header className="flex flex-wrap items-center justify-between gap-3 bg-brand px-4 py-3 text-white">
        <h1 className="text-lg font-extrabold tracking-tight">{t('app.staffTitle')}</h1>
        <div className="flex flex-wrap items-center gap-2">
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
        </div>
      </header>
      {navItems.length > 0 ? (
        <nav
          aria-label={t('frontDesk.nav.label')}
          className="mx-auto flex max-w-3xl flex-wrap gap-3 px-4 pt-3"
        >
          {navItems.map((item) => (
            <Link key={item.to} to={item.to} className="text-sm font-bold text-brand underline">
              {t(item.label)}
            </Link>
          ))}
        </nav>
      ) : null}
      <main className="mx-auto max-w-3xl p-4">{children}</main>
    </div>
  );
}

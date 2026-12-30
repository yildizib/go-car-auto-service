import { Button, HealthIndicator, LanguageSwitcher } from '@ge/ui';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { useAdminSession } from '../auth/use-admin-session.js';

export function Shell({ children }: { children: ReactNode }) {
  const { t } = useTranslation();
  const { admin, logout } = useAdminSession();
  return (
    <div className="min-h-dvh bg-bg text-ink">
      <header className="flex items-center justify-between gap-3 bg-brand px-4 py-3 text-white">
        <h1 className="text-lg font-extrabold tracking-tight">{t('app.adminTitle')}</h1>
        <div className="flex items-center gap-2">
          {admin ? (
            <>
              <span className="text-sm">{t('auth.signedInAs', { name: admin.loginName })}</span>
              <Button variant="soft" size="sm" onClick={() => void logout()}>
                {t('auth.logout')}
              </Button>
            </>
          ) : null}
          <HealthIndicator />
          <LanguageSwitcher />
        </div>
      </header>
      {admin ? (
        <nav className="mx-auto flex max-w-3xl gap-4 px-4 pt-3">
          <Link to="/tenants" className="text-sm font-bold text-brand underline">
            {t('admin.nav.tenants')}
          </Link>
          <Link to="/provision" className="text-sm font-bold text-brand underline">
            {t('admin.nav.provision')}
          </Link>
          <Link to="/support" className="text-sm font-bold text-brand underline">
            {t('admin.support.nav')}
          </Link>
          <Link to="/system" className="text-sm font-bold text-brand underline">
            {t('admin.nav.system')}
          </Link>
        </nav>
      ) : null}
      <main className="mx-auto max-w-3xl p-4">{children}</main>
    </div>
  );
}

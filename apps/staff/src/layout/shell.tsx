import { Button, HealthIndicator, LanguageSwitcher } from '@ge/ui';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { useSession } from '../auth/use-session.js';
import { LocationSwitcher } from './location-switcher.js';

export function Shell({ children }: { children: ReactNode }) {
  const { t } = useTranslation();
  const { session, logout } = useSession();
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
      <main className="mx-auto max-w-3xl p-4">{children}</main>
    </div>
  );
}

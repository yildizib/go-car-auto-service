import { HealthIndicator, LanguageSwitcher } from '@ge/ui';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

export function Shell({ children }: { children: ReactNode }) {
  const { t } = useTranslation();
  return (
    <div className="min-h-dvh bg-bg text-ink">
      <header className="flex items-center justify-between gap-3 bg-brand px-4 py-3 text-white">
        <h1 className="text-lg font-extrabold tracking-tight">{t('app.adminTitle')}</h1>
        <div className="flex items-center gap-2">
          <HealthIndicator />
          <LanguageSwitcher />
        </div>
      </header>
      <main className="mx-auto max-w-3xl p-4">{children}</main>
    </div>
  );
}

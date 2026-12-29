import { createRootRoute, Outlet } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { PwaUpdatePrompt } from '../pwa/pwa-update.js';
import { Shell } from '../layout/shell.js';

function RootLayout() {
  return (
    <>
      <Shell>
        <Outlet />
      </Shell>
      <PwaUpdatePrompt />
    </>
  );
}

function NotFound() {
  const { t } = useTranslation();
  return <p className="text-muted">{t('notFound')}</p>;
}

export const rootRoute = createRootRoute({ component: RootLayout, notFoundComponent: NotFound });

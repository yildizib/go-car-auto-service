import { Button } from '@ge/ui';
import { createRoute, Link } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { useSession } from '../auth/use-session.js';
import { HomeSummaryPanel } from '../front-desk/home/home-summary.js';
import { authedRoute } from './authed.js';

function Home() {
  const { t } = useTranslation();
  const { session } = useSession();
  const granted = session?.permissions ?? [];
  return (
    <section className="grid gap-3" aria-label={t('frontDesk.home.title')}>
      <h2 className="text-2xl font-extrabold">{t('frontDesk.home.title')}</h2>
      <div className="rounded-lg bg-surface p-4 shadow-card">
        <h3 className="text-sm font-extrabold">{t('frontDesk.home.quick')}</h3>
        <div className="mt-2 flex flex-wrap gap-2">
          {granted.includes('visit.create') ? (
            <Link to="/intake">
              <Button size="sm" tabIndex={-1}>
                {t('frontDesk.home.newIntake')}
              </Button>
            </Link>
          ) : null}
          {granted.includes('visit.read') ? (
            <Link to="/visits">
              <Button size="sm" variant="soft" tabIndex={-1}>
                {t('frontDesk.home.visits')}
              </Button>
            </Link>
          ) : null}
        </div>
      </div>
      <HomeSummaryPanel canIntake={granted.includes('visit.create')} />
    </section>
  );
}

export const indexRoute = createRoute({
  getParentRoute: () => authedRoute,
  path: '/',
  component: Home,
});

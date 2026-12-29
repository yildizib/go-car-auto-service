import { useSelectLocation } from '@ge/api-client';
import { Button } from '@ge/ui';
import { createRoute, Navigate } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { useApiErrorMessage } from '../auth/error-message.js';
import { landingFor, useSession } from '../auth/use-session.js';
import { PageCard } from '../layout/page-card.js';
import { rootRoute } from './root.js';

function SelectLocationPage() {
  const { t } = useTranslation();
  const { session, setFromAuthResponse } = useSession();
  const message = useApiErrorMessage();
  const select = useSelectLocation({ mutation: { onSuccess: setFromAuthResponse } });

  const target = landingFor(session);
  if (!session || target !== '/select-location') return <Navigate to={target ?? '/'} replace />;

  return (
    <PageCard title={t('auth.selectLocation.title')} intro={t('auth.selectLocation.intro')}>
      <ul className="grid gap-2">
        {session.locations.map((location) => (
          <li key={location.id}>
            <Button
              variant="ghost"
              className="w-full justify-start"
              disabled={select.isPending}
              onClick={() => select.mutate({ data: { locationId: location.id } })}
            >
              {location.name}
            </Button>
          </li>
        ))}
      </ul>
      {select.isError ? (
        <p role="alert" className="text-sm font-semibold text-err-ink">
          {message(select.error)}
        </p>
      ) : null}
    </PageCard>
  );
}

export const selectLocationRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/select-location',
  component: SelectLocationPage,
});

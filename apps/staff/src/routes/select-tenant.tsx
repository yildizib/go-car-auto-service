import { useSelectTenant } from '@ge/api-client';
import { Button } from '@ge/ui';
import { createRoute, Navigate } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { useApiErrorMessage } from '../auth/error-message.js';
import { landingFor, useSession } from '../auth/use-session.js';
import { PageCard } from '../layout/page-card.js';
import { rootRoute } from './root.js';

function SelectTenantPage() {
  const { t } = useTranslation();
  const { session, setFromAuthResponse } = useSession();
  const message = useApiErrorMessage();
  const select = useSelectTenant({ mutation: { onSuccess: setFromAuthResponse } });

  const target = landingFor(session);
  if (!session || target !== '/select-tenant') return <Navigate to={target ?? '/'} replace />;

  return (
    <PageCard title={t('auth.selectTenant.title')} intro={t('auth.selectTenant.intro')}>
      <ul className="grid gap-2">
        {session.memberships.map((membership) => (
          <li key={membership.membershipId}>
            <Button
              variant="ghost"
              className="w-full justify-between"
              disabled={select.isPending}
              onClick={() => select.mutate({ data: { tenantId: membership.tenantId } })}
            >
              <span>{membership.tenantName}</span>
              <span className="font-normal text-muted">{membership.displayName}</span>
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

export const selectTenantRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/select-tenant',
  component: SelectTenantPage,
});

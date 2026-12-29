import { useListTenants } from '@ge/api-client';
import { StatusBadge } from '@ge/ui';
import { createRoute } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { authedRoute } from './authed.js';

const TONE = { active: 'ok', inactive: 'warn', suspended: 'err' } as const;

function TenantsPage() {
  const { t } = useTranslation();
  const tenants = useListTenants();
  return (
    <section className="grid gap-3" aria-label={t('admin.tenants.title')}>
      <h2 className="text-xl font-extrabold">{t('admin.tenants.title')}</h2>
      {tenants.isPending ? <p className="text-sm">{t('auth.loading')}</p> : null}
      {tenants.data?.length === 0 ? <p className="text-sm">{t('admin.tenants.empty')}</p> : null}
      <ul className="grid gap-2">
        {tenants.data?.map((tenant) => (
          <li key={tenant.id} className="rounded-lg bg-surface p-3 shadow-card">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <strong>{tenant.name}</strong>
              <StatusBadge tone={TONE[tenant.status]}>
                {t(`admin.tenants.status.${tenant.status}`)}
              </StatusBadge>
            </div>
            <div className="mt-1 flex flex-wrap gap-x-4 text-sm text-ink-2">
              <span>{`${t('admin.tenants.locations')}: ${tenant.locationCount}`}</span>
              <span>{`${t('admin.tenants.users')}: ${tenant.activeUserCount}`}</span>
              <span>{`${t('admin.tenants.created')}: ${new Date(tenant.createdAt).toLocaleDateString()}`}</span>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

export const tenantsRoute = createRoute({
  getParentRoute: () => authedRoute,
  path: '/tenants',
  component: TenantsPage,
});

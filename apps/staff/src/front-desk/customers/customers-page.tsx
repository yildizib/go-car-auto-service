import {
  getSearchCustomersQueryKey,
  useCreateCustomer,
  useSearchCustomers,
  useSearchVehicles,
  type CreateCustomerResponse,
} from '@ge/api-client';
import { Button, StatusBadge, TextField } from '@ge/ui';
import { useQueryClient } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { useDeferredValue, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSession } from '../../auth/use-session.js';
import { useFrontDeskErrorMessage } from '../use-front-desk-error.js';
import { CustomerForm } from './customer-form.js';
import { DuplicateHints } from './duplicate-hints.js';

export function CustomersPage() {
  const { t } = useTranslation();
  const errorMessage = useFrontDeskErrorMessage();
  const queryClient = useQueryClient();
  const { session } = useSession();
  const canCreate = session?.permissions.some((p) => p === 'customer.create') ?? false;
  const [q, setQ] = useState('');
  const deferred = useDeferredValue(q.trim());
  const params = deferred ? { q: deferred } : {};
  const customers = useSearchCustomers(params);
  const vehicles = useSearchVehicles(params);
  const [adding, setAdding] = useState(false);
  const [created, setCreated] = useState<CreateCustomerResponse | null>(null);
  const create = useCreateCustomer({
    mutation: {
      gcTime: 0,
      onSuccess: () =>
        void queryClient.invalidateQueries({ queryKey: getSearchCustomersQueryKey() }),
    },
  });

  return (
    <section className="grid gap-3" aria-label={t('frontDesk.customers.title')}>
      <h2 className="text-2xl font-extrabold">{t('frontDesk.customers.title')}</h2>
      <TextField
        label={t('frontDesk.customers.searchLabel')}
        type="search"
        value={q}
        onChange={(e) => setQ(e.target.value)}
      />
      {canCreate && !adding ? (
        <div>
          <Button size="sm" onClick={() => setAdding(true)}>
            {t('frontDesk.customers.add')}
          </Button>
        </div>
      ) : null}
      {create.error ? (
        <p role="alert" className="text-sm font-semibold text-err-ink">
          {errorMessage(create.error)}
        </p>
      ) : null}
      {adding ? (
        <CustomerForm
          pending={create.isPending}
          onCancel={() => setAdding(false)}
          onSubmit={(body) =>
            create.mutate(
              { data: body },
              {
                onSuccess: (res) => {
                  setCreated(res);
                  setAdding(false);
                },
              },
            )
          }
        />
      ) : null}
      {created ? (
        <div className="grid gap-2">
          <p role="status" className="text-sm font-semibold text-ok-ink">
            {t('frontDesk.customers.created', { name: created.customer.displayName })}{' '}
            <Link
              to="/customers/$customerId"
              params={{ customerId: created.customer.id }}
              className="underline"
            >
              {t('frontDesk.customers.openCreated')}
            </Link>
          </p>
          <DuplicateHints duplicates={created.duplicates} />
        </div>
      ) : null}

      <h3 className="text-sm font-extrabold">
        {t('frontDesk.customers.customersHeading')}
        {customers.data ? ` (${customers.data.length})` : ''}
      </h3>
      {customers.isPending ? <p className="text-sm">{t('frontDesk.common.loading')}</p> : null}
      {customers.data?.length === 0 ? (
        <p className="text-sm">{t('frontDesk.common.empty')}</p>
      ) : null}
      <ul className="grid gap-2">
        {customers.data?.map((c) => (
          <li key={c.id} className="rounded-lg bg-surface p-3 shadow-card">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Link
                to="/customers/$customerId"
                params={{ customerId: c.id }}
                className="font-bold text-brand underline"
              >
                {c.displayName}
              </Link>
              <StatusBadge tone={c.status === 'active' ? 'ok' : 'warn'}>
                {t(c.status === 'active' ? 'frontDesk.common.active' : 'frontDesk.common.inactive')}
              </StatusBadge>
            </div>
            <p className="text-xs text-ink-2">
              {[c.primaryPhone, c.plates.join(', ')].filter(Boolean).join(' · ')}
            </p>
          </li>
        ))}
      </ul>

      <h3 className="text-sm font-extrabold">{t('frontDesk.customers.vehiclesHeading')}</h3>
      {vehicles.data?.length === 0 ? (
        <p className="text-sm">{t('frontDesk.common.empty')}</p>
      ) : null}
      <ul className="grid gap-2">
        {vehicles.data?.map((v) => (
          <li key={v.id} className="rounded-lg bg-surface p-3 shadow-card">
            <strong>{v.plate}</strong>
            <span className="ml-2 text-sm text-ink-2">
              {[v.make, v.model].filter(Boolean).join(' ')}
            </span>
            <p className="text-xs text-ink-2">
              {v.currentCustomer ? (
                <Link
                  to="/customers/$customerId"
                  params={{ customerId: v.currentCustomer.id }}
                  className="underline"
                >
                  {v.currentCustomer.displayName}
                </Link>
              ) : (
                t('frontDesk.customers.noOwner')
              )}
            </p>
          </li>
        ))}
      </ul>
    </section>
  );
}

import {
  getGetCustomerHistoryQueryKey,
  useCreateVehicle,
  useGetCustomer,
  useGetCustomerHistory,
  type VehicleView,
} from '@ge/api-client';
import { Button, StatusBadge } from '@ge/ui';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSession } from '../../auth/use-session.js';
import { formatInstant } from '../../time/local-time.js';
import { useFrontDeskErrorMessage } from '../use-front-desk-error.js';
import { VehicleForm } from './vehicle-form.js';

export function CustomerDetail({ customerId }: { customerId: string }) {
  const { t, i18n } = useTranslation();
  const errorMessage = useFrontDeskErrorMessage();
  const queryClient = useQueryClient();
  const { session } = useSession();
  const can = (permission: string) => session?.permissions.some((p) => p === permission) ?? false;
  const customer = useGetCustomer(customerId);
  const history = useGetCustomerHistory(customerId, { query: { enabled: can('history.read') } });
  const [adding, setAdding] = useState(false);
  const [added, setAdded] = useState<VehicleView[]>([]);
  const create = useCreateVehicle({ mutation: { gcTime: 0 } });

  if (customer.isPending) return <p className="text-sm">{t('frontDesk.common.loading')}</p>;
  if (customer.isError || !customer.data)
    return <p role="alert">{t('frontDesk.customers.detail.notFound')}</p>;
  const c = customer.data;

  return (
    <section className="grid gap-3" aria-label={t('frontDesk.customers.detail.title')}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-xl font-extrabold">{c.displayName}</h2>
        <StatusBadge tone={c.status === 'active' ? 'ok' : 'warn'}>
          {t(c.status === 'active' ? 'frontDesk.common.active' : 'frontDesk.common.inactive')}
        </StatusBadge>
      </div>
      <p className="text-sm text-ink-2">{t(`frontDesk.customers.kind.${c.kind}`)}</p>

      <h3 className="text-sm font-extrabold">{t('frontDesk.customers.detail.contacts')}</h3>
      <ul className="grid gap-1 text-sm">
        {c.contacts.map((k) => (
          <li key={k.id}>
            {k.name}
            {k.isPrimary ? ` (${t('frontDesk.customers.detail.primary')})` : ''}
            {[k.phone, k.email].filter(Boolean).map((x) => ` · ${x}`)}
          </li>
        ))}
      </ul>

      {can('vehicle.create') ? (
        <div className="grid gap-2">
          {adding ? (
            <VehicleForm
              customerId={customerId}
              pending={create.isPending}
              onCancel={() => setAdding(false)}
              onSubmit={(body) =>
                create.mutate(
                  { data: body },
                  {
                    onSuccess: (v) => {
                      setAdded((prev) => [...prev, v]);
                      setAdding(false);
                      void queryClient.invalidateQueries({
                        queryKey: getGetCustomerHistoryQueryKey(customerId),
                      });
                    },
                  },
                )
              }
            />
          ) : (
            <div>
              <Button size="sm" variant="soft" onClick={() => setAdding(true)}>
                {t('frontDesk.customers.detail.vehicles')}
              </Button>
            </div>
          )}
          {create.error ? (
            <p role="alert" className="text-sm font-semibold text-err-ink">
              {errorMessage(create.error)}
            </p>
          ) : null}
          {added.map((v) => (
            <div key={v.id} role="status" className="text-sm font-semibold text-ok-ink">
              {t('frontDesk.vehicles.added', { plate: v.plate })}
              {v.vinWarning ? (
                <p className="text-warn-ink">{t('frontDesk.vehicles.vinWarning')}</p>
              ) : null}
            </div>
          ))}
        </div>
      ) : null}

      {can('history.read') ? (
        <>
          <h3 className="text-sm font-extrabold">{t('frontDesk.customers.detail.history')}</h3>
          {history.data &&
          history.data.visits.length === 0 &&
          history.data.appointments.length === 0 ? (
            <p className="text-sm">{t('frontDesk.customers.detail.noHistory')}</p>
          ) : null}
          <ul className="grid gap-2">
            {history.data?.visits.map((v) => (
              <li key={v.id} className="rounded-lg bg-surface p-3 text-sm shadow-card">
                <strong>{v.plate}</strong> · {formatInstant(v.openedAt, i18n.language)}
              </li>
            ))}
            {history.data?.appointments.map((a) => (
              <li key={a.id} className="rounded-lg bg-surface p-3 text-sm shadow-card">
                {formatInstant(a.scheduledAt, i18n.language)} · {a.status}
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </section>
  );
}

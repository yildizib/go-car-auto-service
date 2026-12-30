import { useCreateCustomer, useSearchCustomers } from '@ge/api-client';
import { Button, StatusBadge, TextField } from '@ge/ui';
import { useDeferredValue, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSession } from '../../auth/use-session.js';
import { CustomerForm } from '../customers/customer-form.js';
import { useFrontDeskErrorMessage } from '../use-front-desk-error.js';

type Props = { onPick: (customerId: string) => void };

/** Step 1: find an existing customer or register a new one. */
export function StepCustomer({ onPick }: Props) {
  const { t } = useTranslation();
  const errorMessage = useFrontDeskErrorMessage();
  const { session } = useSession();
  const canCreate = session?.permissions.some((p) => p === 'customer.create') ?? false;
  const [q, setQ] = useState('');
  const deferred = useDeferredValue(q.trim());
  const hits = useSearchCustomers(deferred ? { q: deferred } : {});
  const [adding, setAdding] = useState(false);
  const create = useCreateCustomer({ mutation: { gcTime: 0 } });

  return (
    <div className="grid gap-3">
      <TextField
        label={t('frontDesk.customers.searchLabel')}
        type="search"
        value={q}
        onChange={(e) => setQ(e.target.value)}
      />
      <ul className="grid gap-2">
        {hits.data?.map((c) => (
          <li
            key={c.id}
            className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-surface p-3 shadow-card"
          >
            <span>
              <strong>{c.displayName}</strong>
              <span className="ml-2 text-xs text-ink-2">
                {[c.primaryPhone, c.plates.join(', ')].filter(Boolean).join(' · ')}
              </span>
            </span>
            {c.status === 'active' ? (
              <Button size="sm" onClick={() => onPick(c.id)}>
                {t('frontDesk.intake.select')}
              </Button>
            ) : (
              <StatusBadge tone="warn">{t('frontDesk.common.inactive')}</StatusBadge>
            )}
          </li>
        ))}
      </ul>
      {canCreate && !adding ? (
        <div>
          <Button variant="soft" size="sm" onClick={() => setAdding(true)}>
            {t('frontDesk.intake.newCustomer')}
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
            create.mutate({ data: body }, { onSuccess: (res) => onPick(res.customer.id) })
          }
        />
      ) : null}
    </div>
  );
}

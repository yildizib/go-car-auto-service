import { useCreateVehicle, useSearchVehicles } from '@ge/api-client';
import { Button, StatusBadge, TextField } from '@ge/ui';
import { useDeferredValue, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSession } from '../../auth/use-session.js';
import { VehicleForm } from '../customers/vehicle-form.js';
import { useFrontDeskErrorMessage } from '../use-front-desk-error.js';
import type { Taken } from './scan/capture-state.js';

type Props = { customerId: string; onPick: (vehicleId: string, taken: Taken) => void };

/** Step 2: find the vehicle by plate or register a new one for the chosen customer. */
export function StepVehicle({ customerId, onPick }: Props) {
  const { t } = useTranslation();
  const errorMessage = useFrontDeskErrorMessage();
  const { session } = useSession();
  const canCreate = session?.permissions.some((p) => p === 'vehicle.create') ?? false;
  const canScan = session?.permissions.includes('visit.create') ?? false;
  const [q, setQ] = useState('');
  const deferred = useDeferredValue(q.trim());
  const hits = useSearchVehicles(deferred ? { q: deferred } : {});
  const [adding, setAdding] = useState(false);
  const create = useCreateVehicle({ mutation: { gcTime: 0 } });

  return (
    <div className="grid gap-3">
      <TextField
        label={t('frontDesk.customers.searchLabel')}
        type="search"
        value={q}
        onChange={(e) => setQ(e.target.value)}
      />
      <ul className="grid gap-2">
        {hits.data?.map((v) => (
          <li
            key={v.id}
            className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-surface p-3 shadow-card"
          >
            <span>
              <strong>{v.plate}</strong>
              <span className="ml-2 text-xs text-ink-2">
                {[v.make, v.model, v.currentCustomer?.displayName].filter(Boolean).join(' · ')}
              </span>
            </span>
            {v.status === 'active' ? (
              <Button size="sm" onClick={() => onPick(v.id, {})}>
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
            {t('frontDesk.intake.newVehicle')}
          </Button>
        </div>
      ) : null}
      {create.error ? (
        <p role="alert" className="text-sm font-semibold text-err-ink">
          {errorMessage(create.error)}
        </p>
      ) : null}
      {adding ? (
        <VehicleForm
          customerId={customerId}
          pending={create.isPending}
          canScan={canScan}
          onCancel={() => setAdding(false)}
          onSubmit={(body, taken) =>
            create.mutate({ data: body }, { onSuccess: (res) => onPick(res.id, taken) })
          }
        />
      ) : null}
    </div>
  );
}

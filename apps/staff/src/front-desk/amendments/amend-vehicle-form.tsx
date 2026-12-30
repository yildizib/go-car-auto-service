import {
  getGetVehicleQueryKey,
  getGetVisitQueryKey,
  useAmendVehicle,
  useGetVehicle,
  type AmendVehicleRequest,
  type VehicleView,
} from '@ge/api-client';
import { TextField } from '@ge/ui';
import { useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { ChangeList, ReasonFooter, type Change } from './change-list.js';
import { useAmendmentError } from './use-amendment-error.js';

type Draft = Record<'plate' | 'vin' | 'make' | 'model' | 'year', string>;
const FIELDS = ['plate', 'vin', 'make', 'model', 'year'] as const;

const draftOf = (v: VehicleView): Draft => ({
  plate: v.plate,
  vin: v.vin ?? '',
  make: v.make ?? '',
  model: v.model ?? '',
  year: v.year === null ? '' : String(v.year),
});

/** Only the fields whose trimmed text differs from the current vehicle; an emptied optional field becomes null. */
export function vehicleDelta(
  vehicle: VehicleView,
  draft: Draft,
): { body: Omit<AmendVehicleRequest, 'reason' | 'version'>; valid: boolean } {
  const before = draftOf(vehicle);
  const body: Omit<AmendVehicleRequest, 'reason' | 'version'> = {};
  let valid = true;
  for (const key of FIELDS) {
    const next = draft[key].trim();
    if (next === before[key]) continue;
    if (key === 'plate') {
      if (next === '') valid = false;
      else body.plate = next;
    } else if (key === 'year') {
      const year = Number(next);
      if (next === '') body.year = null;
      else if (Number.isInteger(year) && year >= 1900 && year <= 2100) body.year = year;
      else valid = false;
    } else body[key] = next === '' ? null : next;
  }
  return { body, valid };
}

/** Corrects the delivered vehicle behind a closed visit; shows old → new before saving. */
export function AmendVehicleForm({ vehicleId, visitId }: { vehicleId: string; visitId: string }) {
  const result = useGetVehicle(vehicleId);
  return result.data ? <Form vehicle={result.data} visitId={visitId} /> : null;
}

function Form({ vehicle, visitId }: { vehicle: VehicleView; visitId: string }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const errorMessage = useAmendmentError();
  const amend = useAmendVehicle({ mutation: { gcTime: 0 } });
  const [draft, setDraft] = useState(draftOf(vehicle));
  const [reason, setReason] = useState('');
  const [saved, setSaved] = useState(false);
  const { body, valid } = vehicleDelta(vehicle, draft);
  const before = draftOf(vehicle);
  const changes: Change[] = FIELDS.filter((k) => draft[k].trim() !== before[k]).map((k) => ({
    label: t(`amendments.fields.${k}`),
    before: before[k] === '' ? null : before[k],
    after: draft[k].trim() === '' ? t('amendments.none') : draft[k].trim(),
  }));
  const ready = valid && Object.keys(body).length > 0;

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!ready || reason.trim() === '') return;
    amend.mutate(
      { id: vehicle.id, data: { ...body, reason: reason.trim(), version: vehicle.version } },
      {
        onSuccess: (updated) => {
          queryClient.setQueryData(getGetVehicleQueryKey(vehicle.id), updated);
          void queryClient.invalidateQueries({ queryKey: getGetVisitQueryKey(visitId) });
          setSaved(true);
          setReason('');
        },
      },
    );
  }

  return (
    <form
      className="grid gap-3 rounded-lg bg-surface p-4 shadow-card"
      onSubmit={submit}
      noValidate
      aria-label={t('amendments.titleVehicle')}
    >
      {saved ? (
        <p role="status" className="rounded-md bg-ok-bg p-2 text-sm font-bold text-ok-ink">
          {t('amendments.saved')}
        </p>
      ) : null}
      {FIELDS.map((key) => (
        <TextField
          key={key}
          label={t(`amendments.fields.${key}`)}
          value={draft[key]}
          inputMode={key === 'year' ? 'numeric' : undefined}
          onChange={(e) => {
            setSaved(false);
            setDraft({ ...draft, [key]: e.target.value });
          }}
        />
      ))}
      <ChangeList changes={changes} />
      <ReasonFooter
        reason={reason}
        onReason={setReason}
        error={amend.isError ? errorMessage(amend.error) : null}
        ready={ready}
        pending={amend.isPending}
      />
    </form>
  );
}

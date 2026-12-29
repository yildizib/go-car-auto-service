import type { CreateVehicleRequest } from '@ge/api-client';
import { Button, TextField } from '@ge/ui';
import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';

type Props = {
  customerId?: string;
  pending: boolean;
  onSubmit: (body: CreateVehicleRequest) => void;
  onCancel?: () => void;
};

const blankToNull = (value: string) => (value.trim() ? value.trim() : null);

/** Registers a vehicle. Plate is the only required field; foreign plates are accepted as typed. */
export function VehicleForm({ customerId, pending, onSubmit, onCancel }: Props) {
  const { t } = useTranslation();
  const [plate, setPlate] = useState('');
  const [vin, setVin] = useState('');
  const [make, setMake] = useState('');
  const [model, setModel] = useState('');
  const [year, setYear] = useState('');
  const [invalid, setInvalid] = useState(false);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!plate.trim()) return setInvalid(true);
    setInvalid(false);
    const yearNumber = Number(year);
    onSubmit({
      plate: plate.trim(),
      vin: blankToNull(vin),
      make: blankToNull(make),
      model: blankToNull(model),
      year: year.trim() && Number.isInteger(yearNumber) ? yearNumber : null,
      ...(customerId ? { customerId } : {}),
    });
  };

  return (
    <form onSubmit={submit} noValidate className="grid gap-3 rounded-lg bg-surface p-4 shadow-card">
      <TextField
        label={t('frontDesk.vehicles.plate')}
        value={plate}
        onChange={(e) => setPlate(e.target.value)}
        error={invalid ? t('frontDesk.vehicles.plateRequired') : undefined}
      />
      <TextField
        label={t('frontDesk.vehicles.vin')}
        value={vin}
        onChange={(e) => setVin(e.target.value)}
      />
      <TextField
        label={t('frontDesk.vehicles.make')}
        value={make}
        onChange={(e) => setMake(e.target.value)}
      />
      <TextField
        label={t('frontDesk.vehicles.model')}
        value={model}
        onChange={(e) => setModel(e.target.value)}
      />
      <TextField
        label={t('frontDesk.vehicles.year')}
        inputMode="numeric"
        value={year}
        onChange={(e) => setYear(e.target.value)}
      />
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={pending}>
          {t('frontDesk.common.save')}
        </Button>
        {onCancel ? (
          <Button type="button" variant="soft" size="sm" onClick={onCancel}>
            {t('frontDesk.common.cancel')}
          </Button>
        ) : null}
      </div>
    </form>
  );
}

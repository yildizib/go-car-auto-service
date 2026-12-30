import type { CreateVehicleRequest } from '@ge/api-client';
import { Button, TextField } from '@ge/ui';
import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import type { Held, Taken } from '../intake/scan/capture-state.js';
import { ScanField } from '../intake/scan/scan-field.js';

type Props = {
  customerId?: string;
  pending: boolean;
  /** Offer the photo scan for plate and VIN (new vehicles only). */
  canScan?: boolean;
  onSubmit: (body: CreateVehicleRequest, taken: Taken) => void;
  onCancel?: () => void;
};

const blankToNull = (value: string) => (value.trim() ? value.trim() : null);

/** Registers a vehicle. Plate is the only required field; foreign plates are accepted as typed. */
export function VehicleForm({ customerId, pending, canScan = false, onSubmit, onCancel }: Props) {
  const { t } = useTranslation();
  const [plate, setPlate] = useState('');
  const [vin, setVin] = useState('');
  const [plateHeld, setPlateHeld] = useState<Held | undefined>();
  const [vinHeld, setVinHeld] = useState<Held | undefined>();
  const [make, setMake] = useState('');
  const [model, setModel] = useState('');
  const [year, setYear] = useState('');
  const [invalid, setInvalid] = useState(false);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!plate.trim()) return setInvalid(true);
    setInvalid(false);
    const yearNumber = Number(year);
    const taken: Taken = {
      plate: { held: plateHeld, value: plate.trim() },
      ...(vin.trim() ? { vin: { held: vinHeld, value: vin.trim() } } : {}),
    };
    onSubmit(
      {
        plate: plate.trim(),
        vin: blankToNull(vin),
        make: blankToNull(make),
        model: blankToNull(model),
        year: year.trim() && Number.isInteger(yearNumber) ? yearNumber : null,
        ...(customerId ? { customerId } : {}),
      },
      taken,
    );
  };

  return (
    <form onSubmit={submit} noValidate className="grid gap-3 rounded-lg bg-surface p-4 shadow-card">
      <ScanField
        field="plate"
        label={t('frontDesk.vehicles.plate')}
        value={plate}
        onChange={setPlate}
        onHeld={setPlateHeld}
        canScan={canScan}
        error={invalid ? t('frontDesk.vehicles.plateRequired') : undefined}
      />
      <ScanField
        field="vin"
        label={t('frontDesk.vehicles.vin')}
        value={vin}
        onChange={setVin}
        onHeld={setVinHeld}
        canScan={canScan}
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

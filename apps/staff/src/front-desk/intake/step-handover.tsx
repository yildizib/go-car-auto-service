import type { CustomerView, OpenVisitRequest } from '@ge/api-client';
import { Button, TextField } from '@ge/ui';
import { useRef, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { useSession } from '../../auth/use-session.js';
import type { Held, Taken } from './scan/capture-state.js';
import { ScanField } from './scan/scan-field.js';

type Props = {
  customerId: string;
  vehicleId: string;
  appointmentId: string | undefined;
  customer: CustomerView | undefined;
  pending: boolean;
  onSubmit: (body: OpenVisitRequest, taken: Taken) => Promise<unknown>;
};

type Invalid = 'name' | 'phone' | 'odometer' | null;

/** Step 3: who dropped the vehicle off and its odometer (a reading or a reason, never both). */
export function StepHandover({
  customerId,
  vehicleId,
  appointmentId,
  customer,
  pending,
  onSubmit,
}: Props) {
  const { t } = useTranslation();
  const primary = customer?.contacts.find((c) => c.isPrimary) ?? customer?.contacts[0];
  const [name, setName] = useState(customer?.displayName ?? '');
  const [phone, setPhone] = useState(primary?.phone ?? '');
  const [nationalId, setNationalId] = useState('');
  const [unavailable, setUnavailable] = useState(false);
  const [km, setKm] = useState('');
  const [kmHeld, setKmHeld] = useState<Held | undefined>();
  const { session } = useSession();
  const canScan = session?.permissions.includes('visit.create') ?? false;
  const [reason, setReason] = useState('');
  const [invalid, setInvalid] = useState<Invalid>(null);
  const sent = useRef(false);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (sent.current || pending) return;
    if (!name.trim()) return setInvalid('name');
    if (!phone.trim()) return setInvalid('phone');
    const kmNumber = Number(km);
    const hasKm = !unavailable && km.trim() !== '' && Number.isFinite(kmNumber) && kmNumber >= 0;
    if (unavailable ? !reason.trim() : !hasKm) return setInvalid('odometer');
    setInvalid(null);
    sent.current = true;
    const body: OpenVisitRequest = {
      customerId,
      vehicleId,
      ...(appointmentId ? { appointmentId } : {}),
      ...(unavailable
        ? { odometerUnavailableReason: reason.trim() }
        : { odometerKm: Math.round(kmNumber) }),
      dropoff: {
        name: name.trim(),
        phone: phone.trim(),
        ...(nationalId.trim() ? { nationalId: nationalId.trim() } : {}),
      },
    };
    const taken: Taken = unavailable
      ? {}
      : { odometer: { held: kmHeld, value: String(Math.round(kmNumber)) } };
    void onSubmit(body, taken).finally(() => {
      sent.current = false;
    });
  };

  const odometerError =
    invalid === 'odometer' ? t('frontDesk.intake.errors.odometerRequired') : undefined;

  return (
    <form onSubmit={submit} noValidate className="grid gap-3 rounded-lg bg-surface p-4 shadow-card">
      <TextField
        label={t('frontDesk.intake.dropoffName')}
        value={name}
        onChange={(e) => setName(e.target.value)}
        error={invalid === 'name' ? t('frontDesk.intake.errors.nameRequired') : undefined}
      />
      <TextField
        label={t('frontDesk.intake.dropoffPhone')}
        type="tel"
        value={phone}
        onChange={(e) => setPhone(e.target.value)}
        error={invalid === 'phone' ? t('frontDesk.intake.errors.phoneRequired') : undefined}
      />
      <TextField
        label={t('frontDesk.intake.nationalId')}
        type="password"
        autoComplete="off"
        value={nationalId}
        onChange={(e) => setNationalId(e.target.value)}
      />
      <fieldset className="grid gap-2">
        <label className="flex items-center gap-2 text-sm">
          <input
            type="radio"
            name="odometer"
            checked={!unavailable}
            onChange={() => setUnavailable(false)}
          />
          {t('frontDesk.intake.odometerKnown')}
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="radio"
            name="odometer"
            checked={unavailable}
            onChange={() => setUnavailable(true)}
          />
          {t('frontDesk.intake.odometerUnavailable')}
        </label>
      </fieldset>
      {unavailable ? (
        <TextField
          key="reason"
          label={t('frontDesk.intake.unavailableReason')}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          error={odometerError}
        />
      ) : (
        <ScanField
          key="km"
          field="odometer"
          label={t('frontDesk.intake.odometerKm')}
          inputMode="numeric"
          value={km}
          onChange={setKm}
          onHeld={setKmHeld}
          canScan={canScan}
          error={odometerError}
        />
      )}
      <Button type="submit" disabled={pending}>
        {t('frontDesk.intake.submit')}
      </Button>
    </form>
  );
}

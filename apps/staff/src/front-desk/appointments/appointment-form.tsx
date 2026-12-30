import type { AppointmentView } from '@ge/api-client';
import { Button, TextField } from '@ge/ui';
import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { localDateTimeToUtc } from '../../time/local-time.js';
import { deviceTimeZone } from './use-appointments.js';

export type AppointmentDraft = { scheduledAt: string; note: string | null };

type Props = {
  appointment?: AppointmentView | undefined;
  defaultDate: string;
  pending: boolean;
  onSubmit: (draft: AppointmentDraft) => void;
  onCancel: () => void;
};

const pad = (n: number) => String(n).padStart(2, '0');

/** Books or reschedules an appointment. The chosen device-local time is sent as a UTC instant. */
export function AppointmentForm({ appointment, defaultDate, pending, onSubmit, onCancel }: Props) {
  const { t } = useTranslation();
  const existing = appointment ? new Date(appointment.scheduledAt) : null;
  const [date, setDate] = useState(
    existing
      ? `${existing.getFullYear()}-${pad(existing.getMonth() + 1)}-${pad(existing.getDate())}`
      : defaultDate,
  );
  const [time, setTime] = useState(
    existing ? `${pad(existing.getHours())}:${pad(existing.getMinutes())}` : '09:00',
  );
  const [note, setNote] = useState(appointment?.note ?? '');
  const [invalid, setInvalid] = useState(false);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!date || !time) return setInvalid(true);
    setInvalid(false);
    onSubmit({ scheduledAt: localDateTimeToUtc(date, time), note: note.trim() || null });
  };
  const required = invalid ? t('frontDesk.appointments.errors.timeRequired') : undefined;

  return (
    <form onSubmit={submit} noValidate className="grid gap-3 rounded-lg bg-surface p-4 shadow-card">
      <TextField
        label={t('frontDesk.appointments.date')}
        type="date"
        value={date}
        onChange={(e) => setDate(e.target.value)}
        error={required}
      />
      <TextField
        label={t('frontDesk.appointments.time')}
        type="time"
        value={time}
        onChange={(e) => setTime(e.target.value)}
        error={required}
      />
      <p className="text-xs text-ink-2">
        {t('frontDesk.appointments.zone', { zone: deviceTimeZone() })}
      </p>
      <TextField
        label={t('frontDesk.appointments.note')}
        value={note}
        onChange={(e) => setNote(e.target.value)}
      />
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={pending}>
          {t('frontDesk.common.save')}
        </Button>
        <Button type="button" variant="soft" size="sm" onClick={onCancel}>
          {t('frontDesk.common.cancel')}
        </Button>
      </div>
    </form>
  );
}

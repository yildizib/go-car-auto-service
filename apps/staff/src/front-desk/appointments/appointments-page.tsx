import {
  getListAppointmentsQueryKey,
  useCancelAppointment,
  useCreateAppointment,
  useUpdateAppointment,
  type AppointmentView,
} from '@ge/api-client';
import { Button, StatusBadge, TextField } from '@ge/ui';
import { useQueryClient } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { useSession } from '../../auth/use-session.js';
import { formatInstant } from '../../time/local-time.js';
import { useFrontDeskErrorMessage } from '../use-front-desk-error.js';
import { AppointmentForm } from './appointment-form.js';
import { todayLocal, useDayAppointments } from './use-appointments.js';

type Editing = AppointmentView | 'new' | null;

const TONE = { scheduled: 'info', converted: 'ok', canceled: 'warn' } as const;

export function AppointmentsPage() {
  const { t, i18n } = useTranslation();
  const errorMessage = useFrontDeskErrorMessage();
  const queryClient = useQueryClient();
  const { session } = useSession();
  const can = (permission: string) => session?.permissions.some((p) => p === permission) ?? false;
  const locations = session?.locations ?? [];
  const [date, setDate] = useState(() => todayLocal());
  const [pickedLocation, setPickedLocation] = useState<string | null>(null);
  const locationId = pickedLocation ?? session?.activeLocation?.id ?? locations[0]?.id ?? '';
  const [editing, setEditing] = useState<Editing>(null);
  const [canceling, setCanceling] = useState<AppointmentView | null>(null);
  const [reason, setReason] = useState('');
  const [reasonMissing, setReasonMissing] = useState(false);

  const list = useDayAppointments(locationId, date);
  const refresh = () =>
    void queryClient.invalidateQueries({ queryKey: getListAppointmentsQueryKey().slice(0, 1) });
  const mutation = { mutation: { gcTime: 0, onSuccess: refresh } };
  const create = useCreateAppointment(mutation);
  const update = useUpdateAppointment(mutation);
  const cancel = useCancelAppointment(mutation);
  const failure = create.error ?? update.error ?? cancel.error;

  const reset = () => {
    create.reset();
    update.reset();
    cancel.reset();
  };

  const submitCancel = (event: FormEvent) => {
    event.preventDefault();
    if (!canceling) return;
    if (!reason.trim()) return setReasonMissing(true);
    setReasonMissing(false);
    cancel.mutate(
      { id: canceling.id, data: { reason: reason.trim(), version: canceling.version } },
      {
        onSuccess: () => {
          setCanceling(null);
          setReason('');
        },
      },
    );
  };

  return (
    <section className="grid gap-3" aria-label={t('frontDesk.appointments.title')}>
      <h2 className="text-xl font-extrabold">{t('frontDesk.appointments.title')}</h2>
      <div className="flex flex-wrap items-end gap-3">
        <TextField
          label={t('frontDesk.appointments.date')}
          type="date"
          value={date}
          onChange={(e) => setDate(e.target.value)}
        />
        <label className="grid gap-1 text-xs font-bold text-ink-2">
          {t('frontDesk.appointments.location')}
          <select
            value={locationId}
            onChange={(e) => setPickedLocation(e.target.value)}
            className="min-h-[38px] rounded-md border border-line bg-surface px-3 py-2 text-sm text-ink"
          >
            {locations.map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
          </select>
        </label>
        {can('appointment.create') && editing !== 'new' ? (
          <Button
            size="sm"
            onClick={() => {
              reset();
              setEditing('new');
            }}
          >
            {t('frontDesk.appointments.add')}
          </Button>
        ) : null}
      </div>

      {failure ? (
        <p role="alert" className="text-sm font-semibold text-err-ink">
          {errorMessage(failure)}
        </p>
      ) : null}

      {editing ? (
        <AppointmentForm
          key={editing === 'new' ? 'new' : editing.id}
          appointment={editing === 'new' ? undefined : editing}
          defaultDate={date}
          pending={create.isPending || update.isPending}
          onCancel={() => setEditing(null)}
          onSubmit={(draft) =>
            editing === 'new'
              ? create.mutate(
                  {
                    data: {
                      scheduledAt: draft.scheduledAt,
                      ...(draft.note ? { note: draft.note } : {}),
                    },
                  },
                  { onSuccess: () => setEditing(null) },
                )
              : update.mutate(
                  {
                    id: editing.id,
                    data: {
                      scheduledAt: draft.scheduledAt,
                      note: draft.note,
                      version: editing.version,
                    },
                  },
                  { onSuccess: () => setEditing(null) },
                )
          }
        />
      ) : null}

      {canceling ? (
        <form
          key={`cancel-${canceling.id}`}
          onSubmit={submitCancel}
          noValidate
          className="grid gap-3 rounded-lg bg-surface p-4 shadow-card"
        >
          <TextField
            label={t('frontDesk.appointments.cancelReason')}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            error={reasonMissing ? t('frontDesk.appointments.errors.reasonRequired') : undefined}
          />
          <div className="flex gap-2">
            <Button type="submit" size="sm" disabled={cancel.isPending}>
              {t('frontDesk.appointments.confirmCancel')}
            </Button>
            <Button type="button" variant="soft" size="sm" onClick={() => setCanceling(null)}>
              {t('frontDesk.common.cancel')}
            </Button>
          </div>
        </form>
      ) : null}

      {list.isPending ? <p className="text-sm">{t('frontDesk.common.loading')}</p> : null}
      {list.data?.length === 0 ? (
        <p className="text-sm">{t('frontDesk.appointments.none')}</p>
      ) : null}
      <ul className="grid gap-2">
        {list.data?.map((a) => (
          <li key={a.id} className="rounded-lg bg-surface p-3 shadow-card">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <strong>{formatInstant(a.scheduledAt, i18n.language)}</strong>
              <StatusBadge tone={TONE[a.status]}>
                {t(`frontDesk.appointments.status.${a.status}`)}
              </StatusBadge>
            </div>
            <p className="text-sm text-ink-2">
              {[a.customer?.label, a.vehicle?.label, a.note].filter(Boolean).join(' · ')}
            </p>
            {a.cancellationReason ? (
              <p className="text-xs text-ink-2">{a.cancellationReason}</p>
            ) : null}
            {a.status === 'scheduled' ? (
              <div className="mt-2 flex flex-wrap gap-2">
                {can('visit.create') ? (
                  <Link
                    to="/intake"
                    search={{
                      appointmentId: a.id,
                      ...(a.customer ? { customerId: a.customer.id } : {}),
                      ...(a.vehicle ? { vehicleId: a.vehicle.id } : {}),
                    }}
                    className="inline-flex items-center rounded-md bg-brand px-3 py-1.5 text-sm font-bold text-white"
                  >
                    {t('frontDesk.intake.receive')}
                  </Link>
                ) : null}
                {can('appointment.update') ? (
                  <Button
                    variant="soft"
                    size="sm"
                    onClick={() => {
                      reset();
                      setEditing(a);
                    }}
                  >
                    {t('frontDesk.appointments.reschedule')}
                  </Button>
                ) : null}
                {can('appointment.cancel') ? (
                  <Button
                    variant="soft"
                    size="sm"
                    onClick={() => {
                      reset();
                      setCanceling(a);
                    }}
                  >
                    {t('frontDesk.appointments.cancel')}
                  </Button>
                ) : null}
              </div>
            ) : null}
          </li>
        ))}
      </ul>
    </section>
  );
}

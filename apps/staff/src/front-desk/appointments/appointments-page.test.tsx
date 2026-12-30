import { resources } from '@ge/i18n';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { localDateTimeToUtc, localDayRangeUtc } from '../../time/local-time.js';
import { refreshWith } from '../../team/fixtures.js';
import { bodyOf, calls, json, LOC_A, renderApp, stubApi } from '../../testing/render-app.js';
import { deviceTimeZone, todayLocal } from './use-appointments.js';

const tr = resources.tr.common.frontDesk;
const APPT_ID = 'aaaaaaaa-0000-4000-8000-000000000001';
const ALL = ['appointment.read', 'appointment.create', 'appointment.update', 'appointment.cancel'];

const appt = (overrides: Record<string, unknown> = {}) => ({
  id: APPT_ID,
  locationId: LOC_A.id,
  customer: { id: 'c1', label: 'Ayşe Yılmaz' },
  vehicle: null,
  scheduledAt: '2027-05-10T09:00:00.000Z',
  status: 'scheduled',
  note: null,
  cancellationReason: null,
  version: 4,
  ...overrides,
});

const listKey = () => {
  const { from, to } = localDayRangeUtc(todayLocal());
  return `GET /api/v1/appointments?locationId=${LOC_A.id}&from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`;
};

function api(extra: Record<string, (body: unknown) => Response> = {}, permissions = ALL) {
  return stubApi({
    'POST /api/v1/auth/refresh': refreshWith(permissions),
    [listKey()]: () => json(200, [appt()]),
    ...extra,
  });
}

describe('appointments screens', () => {
  afterEach(() => vi.unstubAllGlobals());

  it("requests the active location's local day as a half-open UTC range", async () => {
    const mock = api();
    renderApp('/appointments');
    expect(await screen.findByText('Ayşe Yılmaz')).toBeInTheDocument();
    expect(calls(mock, listKey())).toHaveLength(1);
  });

  it('shows the device time zone and sends only the UTC instant (plus a note)', async () => {
    const mock = api({ 'POST /api/v1/appointments': () => json(201, appt()) });
    renderApp('/appointments');
    const u = userEvent.setup();
    await u.click(await screen.findByRole('button', { name: tr.appointments.add }));
    expect(screen.getByText(`Saat dilimi: ${deviceTimeZone()}`)).toBeInTheDocument();
    const date = screen.getAllByLabelText(tr.appointments.date).at(-1)!;
    await u.clear(date);
    await u.type(date, '2027-05-10');
    const time = screen.getByLabelText(tr.appointments.time);
    await u.clear(time);
    await u.type(time, '09:30');
    await u.click(screen.getByRole('button', { name: tr.common.save }));
    await waitFor(() => expect(calls(mock, 'POST /api/v1/appointments')).toHaveLength(1));
    expect(bodyOf(calls(mock, 'POST /api/v1/appointments')[0])).toEqual({
      scheduledAt: localDateTimeToUtc('2027-05-10', '09:30'),
    });
  });

  it('cancelling needs a reason, then sends it with the version', async () => {
    const mock = api({
      [`POST /api/v1/appointments/${APPT_ID}/cancel`]: () =>
        json(200, appt({ status: 'canceled' })),
    });
    renderApp('/appointments');
    const u = userEvent.setup();
    await u.click(await screen.findByRole('button', { name: tr.appointments.cancel }));
    await u.click(screen.getByRole('button', { name: tr.appointments.confirmCancel }));
    expect(await screen.findByText(tr.appointments.errors.reasonRequired)).toBeInTheDocument();
    expect(calls(mock, `POST /api/v1/appointments/${APPT_ID}/cancel`)).toHaveLength(0);
    await u.type(screen.getByLabelText(tr.appointments.cancelReason), 'müşteri vazgeçti');
    await u.click(screen.getByRole('button', { name: tr.appointments.confirmCancel }));
    await waitFor(() =>
      expect(calls(mock, `POST /api/v1/appointments/${APPT_ID}/cancel`)).toHaveLength(1),
    );
    expect(bodyOf(calls(mock, `POST /api/v1/appointments/${APPT_ID}/cancel`)[0])).toEqual({
      reason: 'müşteri vazgeçti',
      version: 4,
    });
  });

  it.each([
    ['version_conflict', 409, tr.errors.version_conflict],
    ['wrong_location', 403, tr.errors.wrong_location],
  ])('a %s failure shows its message', async (code, status, message) => {
    api({ [`POST /api/v1/appointments/${APPT_ID}/cancel`]: () => json(status, { code }) });
    renderApp('/appointments');
    const u = userEvent.setup();
    await u.click(await screen.findByRole('button', { name: tr.appointments.cancel }));
    await u.type(screen.getByLabelText(tr.appointments.cancelReason), 'x');
    await u.click(screen.getByRole('button', { name: tr.appointments.confirmCancel }));
    expect(await screen.findByRole('alert')).toHaveTextContent(message);
  });

  it('hides create, edit and cancel without their permissions', async () => {
    api({}, ['appointment.read']);
    renderApp('/appointments');
    expect(await screen.findByText('Ayşe Yılmaz')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: tr.appointments.add })).toBeNull();
    expect(screen.queryByRole('button', { name: tr.appointments.cancel })).toBeNull();
    expect(screen.queryByRole('button', { name: tr.appointments.reschedule })).toBeNull();
  });
});

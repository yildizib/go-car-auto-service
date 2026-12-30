import { resources } from '@ge/i18n';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { EVENT_CODES } from '../history/event-label.js';
import { formatInstant, localDayRangeUtc } from '../../time/local-time.js';
import { refreshWith } from '../../team/fixtures.js';
import { json, LOC_A, renderApp } from '../../testing/render-app.js';
import { todayLocal } from '../appointments/use-appointments.js';

const tr = resources.tr.common.frontDesk;
const VISIT_ID = 'bbbbbbbb-2222-4222-8222-bbbbbbbbbbbb';
const visit = {
  id: VISIT_ID,
  locationId: LOC_A.id,
  customerId: '77777777-7777-4777-8777-777777777777',
  vehicleId: '99999999-9999-4999-8999-999999999999',
  appointmentId: null,
  status: 'open',
  customerName: 'Ayşe Yılmaz',
  plate: '34 ABC 123',
  odometerKm: 1200,
  odometerUnavailableReason: null,
  openedAt: '2026-12-30T09:00:00.000Z',
  version: 1,
};
const entry = (eventCode: string, id = eventCode) => ({
  id,
  eventCode,
  eventData: {},
  actorName: 'Ayşe Usta',
  occurredAt: '2026-12-30T09:05:00.000Z',
  locationId: LOC_A.id,
  visitId: VISIT_ID,
  subjectType: 'visit',
  subjectId: VISIT_ID,
});

function stub(timeline = [entry('visit.opened')]) {
  const seen: URL[] = [];
  const mock = vi.fn<typeof fetch>((input, init) => {
    const raw = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const url = new URL(raw, 'http://x');
    const method = init?.method ?? 'GET';
    if (method === 'POST' && url.pathname === '/api/v1/auth/refresh')
      return Promise.resolve(refreshWith(['visit.read', 'visit.create', 'customer.read'])());
    if (url.pathname === '/api/v1/health')
      return Promise.resolve(json(200, { status: 'ok', db: 'up', version: '0' }));
    if (url.pathname === '/api/v1/visits') {
      seen.push(url);
      return Promise.resolve(json(200, [visit]));
    }
    if (url.pathname === `/api/v1/visits/${VISIT_ID}`)
      return Promise.resolve(
        json(200, {
          visit,
          handovers: [
            {
              kind: 'dropoff',
              name: 'Ayşe Yılmaz',
              phone: '+905551112233',
              nationalIdMasked: '*******8901',
              staffName: 'Ayşe Usta',
              occurredAt: '2026-12-30T09:00:00.000Z',
            },
          ],
          timeline,
        }),
      );
    return Promise.resolve(json(404, { code: 'not_found' }));
  });
  vi.stubGlobal('fetch', mock);
  return seen;
}

describe('visit screens', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('lists today by default and filters by status and range', async () => {
    const seen = stub();
    renderApp('/visits');
    expect(await screen.findByText(/34 ABC 123/)).toBeInTheDocument();
    const today = localDayRangeUtc(todayLocal());
    expect(seen[0]?.searchParams.get('from')).toBe(today.from);
    expect(seen[0]?.searchParams.get('to')).toBe(today.to);
    expect(seen[0]?.searchParams.has('status')).toBe(false);

    const u = userEvent.setup();
    await u.selectOptions(screen.getByLabelText(tr.visits.status), 'closed');
    await waitFor(() => expect(seen.at(-1)?.searchParams.get('status')).toBe('closed'));
    await u.clear(screen.getByLabelText(tr.visits.from));
    await u.type(screen.getByLabelText(tr.visits.from), '2026-12-01');
    await waitFor(() =>
      expect(seen.at(-1)?.searchParams.get('from')).toBe(localDayRangeUtc('2026-12-01').from),
    );
  });

  it('detail shows the masked national id only and the localised timeline', async () => {
    stub([entry('visit.opened'), entry('visit.handover.dropoff'), entry('something.new', 'x')]);
    renderApp(`/visits/${VISIT_ID}`);
    const u = userEvent.setup();
    await u.click(await screen.findByRole('tab', { name: tr.visits.tabs.handover }));
    expect(await screen.findByText('*******8901')).toBeInTheDocument();
    expect(screen.queryByText('12345678901')).not.toBeInTheDocument();
    await u.click(screen.getByRole('tab', { name: tr.visits.tabs.timeline }));
    const timeline = screen.getByRole('list', { name: tr.visits.timeline });
    expect(within(timeline).getByText(tr.events['visit.opened'])).toBeInTheDocument();
    expect(within(timeline).getByText(tr.events['visit.handover.dropoff'])).toBeInTheDocument();
    expect(within(timeline).getByText(tr.events.unknown)).toBeInTheDocument();
    expect(
      within(timeline).getAllByText(
        new RegExp(
          formatInstant('2026-12-30T09:05:00.000Z', 'tr').replace(/[.*+?^${}()|[\]\\]/g, '\\$&'),
        ),
      ),
    ).not.toHaveLength(0);
  });

  it('every event code has text in all three locales', () => {
    for (const locale of ['tr', 'en', 'es'] as const) {
      const events = resources[locale].common.frontDesk.events as Record<string, string>;
      for (const code of EVENT_CODES) expect(events[code], `${locale} ${code}`).toBeTruthy();
      expect(events.unknown).toBeTruthy();
    }
  });
});

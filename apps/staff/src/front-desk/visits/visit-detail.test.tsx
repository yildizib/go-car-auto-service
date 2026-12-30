import { resources } from '@ge/i18n';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { refreshWith } from '../../team/fixtures.js';
import { json, LOC_A, LOC_B, renderApp } from '../../testing/render-app.js';

const tr = resources.tr.common.frontDesk;
const VISIT_ID = 'bbbbbbbb-2222-4222-8222-bbbbbbbbbbbb';
const visitOf = (overrides: Record<string, unknown> = {}) => ({
  id: VISIT_ID,
  locationId: LOC_A.id,
  customerId: '77777777-7777-4777-8777-777777777777',
  vehicleId: '99999999-9999-4999-8999-999999999999',
  appointmentId: null,
  status: 'open',
  customerName: 'Ayşe Yılmaz',
  plate: '34 ABC 123',
  odometerKm: 42860,
  odometerUnavailableReason: null,
  openedAt: '2026-12-30T09:00:00.000Z',
  version: 1,
  ...overrides,
});
const part = {
  id: 'cccccccc-3333-4333-8333-cccccccccccc',
  partName: 'Yağ filtresi',
  partCode: 'OF-1',
  quantity: 2,
  addedBy: 'Ayşe Usta',
  createdAt: '2026-12-30T09:10:00.000Z',
  voidedAt: null,
  version: 1,
};
const operation = {
  id: 'dddddddd-4444-4444-8444-dddddddddddd',
  visitId: VISIT_ID,
  kind: 'free',
  templateRevisionId: null,
  title: 'Far ayarı',
  titles: null,
  note: null,
  createdBy: 'Ayşe Usta',
  createdAt: '2026-12-30T09:05:00.000Z',
  voidedAt: null,
  version: 1,
  items: [],
  parts: [part],
};

function stub(visit: Record<string, unknown>) {
  vi.stubGlobal(
    'fetch',
    vi.fn<typeof fetch>((input, init) => {
      const raw = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      const { pathname } = new URL(raw, 'http://x');
      if ((init?.method ?? 'GET') === 'POST' && pathname === '/api/v1/auth/refresh')
        return Promise.resolve(refreshWith(['visit.read', 'operation.read'])());
      if (pathname === '/api/v1/health')
        return Promise.resolve(json(200, { status: 'ok', db: 'up', version: '0' }));
      if (pathname === `/api/v1/visits/${VISIT_ID}`)
        return Promise.resolve(
          json(200, {
            visit,
            handovers: [],
            timeline: [
              {
                id: 'e1',
                eventCode: 'visit.opened',
                eventData: {},
                actorName: 'Ayşe Usta',
                occurredAt: '2026-12-30T09:05:00.000Z',
                locationId: LOC_A.id,
                visitId: VISIT_ID,
                subjectType: 'visit',
                subjectId: VISIT_ID,
              },
            ],
          }),
        );
      if (pathname === `/api/v1/visits/${VISIT_ID}/operations`)
        return Promise.resolve(json(200, { operations: [operation] }));
      return Promise.resolve(json(404, { code: 'not_found' }));
    }),
  );
}

describe('visit detail', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('shows the header, four tabs and the operations tab by default', async () => {
    stub(visitOf());
    renderApp(`/visits/${VISIT_ID}`);
    expect(await screen.findByRole('heading', { name: /34 ABC 123/ })).toBeInTheDocument();
    expect(screen.getByText(/Ayşe Yılmaz/)).toBeInTheDocument();
    expect(screen.getByText(/42[.,\s]?860 km/)).toBeInTheDocument();
    expect(screen.getByText(tr.visits.open)).toBeInTheDocument();
    for (const name of Object.values(tr.visits.tabs))
      expect(screen.getByRole('tab', { name })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: tr.visits.tabs.work })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    expect(await screen.findByRole('article', { name: 'Far ayarı' })).toBeInTheDocument();
    expect(screen.queryByText(tr.visits.readOnly)).not.toBeInTheDocument();
  });

  it('switches to the timeline from its tab and from the history button', async () => {
    stub(visitOf());
    renderApp(`/visits/${VISIT_ID}`);
    const u = userEvent.setup();
    await u.click(await screen.findByRole('tab', { name: tr.visits.tabs.timeline }));
    const panel = screen.getByRole('tabpanel');
    expect(within(panel).getByText(tr.events['visit.opened'])).toBeInTheDocument();

    await u.click(screen.getByRole('tab', { name: tr.visits.tabs.work }));
    expect(screen.queryByText(tr.events['visit.opened'])).not.toBeInTheDocument();
    await u.click(screen.getByRole('button', { name: tr.visits.history }));
    expect(screen.getByRole('tab', { name: tr.visits.tabs.timeline })).toHaveAttribute(
      'aria-selected',
      'true',
    );
  });

  it('lists the parts on the parts tab', async () => {
    stub(visitOf());
    renderApp(`/visits/${VISIT_ID}`);
    const u = userEvent.setup();
    await u.click(await screen.findByRole('tab', { name: tr.visits.tabs.parts }));
    expect(await screen.findByText(/Yağ filtresi/)).toBeInTheDocument();
    expect(screen.getByText(/× 2/)).toBeInTheDocument();
  });

  it('shows the read-only callout for a closed visit and for another location', async () => {
    stub(visitOf({ status: 'closed' }));
    const first = renderApp(`/visits/${VISIT_ID}`);
    expect(await screen.findByText(tr.visits.readOnly)).toBeInTheDocument();
    first.unmount();

    stub(visitOf({ locationId: LOC_B.id }));
    renderApp(`/visits/${VISIT_ID}`);
    expect(await screen.findByText(tr.visits.readOnly)).toBeInTheDocument();
  });
});

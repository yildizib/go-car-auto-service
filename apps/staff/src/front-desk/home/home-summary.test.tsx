import { resources } from '@ge/i18n';
import { screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { refreshWith } from '../../team/fixtures.js';
import { json, LOC_A, renderApp } from '../../testing/render-app.js';

const tr = resources.tr.common.frontDesk.home;
const APPT_ID = 'aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa';

const visitItem = {
  id: 'bbbbbbbb-2222-4222-8222-bbbbbbbbbbbb',
  locationId: LOC_A.id,
  customerName: 'Ayşe Yılmaz',
  plate: '34 ABC 123',
  odometerKm: 1200,
  openedAt: '2026-12-30T09:00:00.000Z',
};
const apptItem = {
  id: APPT_ID,
  locationId: LOC_A.id,
  customer: { id: 'c1', label: 'Mehmet Kaya' },
  vehicle: { id: 'v1', label: '06 XYZ 987' },
  scheduledAt: '2026-12-30T12:00:00.000Z',
  status: 'scheduled',
  note: 'Fren sesi',
  cancellationReason: null,
  version: 1,
};
const full = {
  openVisitsHere: { count: 3, items: [visitItem] },
  openVisitsTenant: { count: 7 },
  scheduledAppointments: { count: 2, items: [apptItem] },
  registry: { vehicles: 40, customers: 25 },
};

function stub(summary: () => Response, permissions = ['visit.read']) {
  vi.stubGlobal(
    'fetch',
    vi.fn<typeof fetch>((input, init) => {
      const raw = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      const url = new URL(raw, 'http://x');
      if ((init?.method ?? 'GET') === 'POST' && url.pathname === '/api/v1/auth/refresh')
        return Promise.resolve(refreshWith(permissions)());
      if (url.pathname === '/api/v1/health')
        return Promise.resolve(json(200, { status: 'ok', db: 'up', version: '0' }));
      if (url.pathname === '/api/v1/home/summary') return Promise.resolve(summary());
      return Promise.resolve(json(404, { code: 'not_found' }));
    }),
  );
}

describe('home summary', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('shows the four cards and both lists', async () => {
    stub(() => json(200, full));
    renderApp('/');
    expect(await screen.findByText(tr.cards.openHere)).toBeInTheDocument();
    const cards = screen.getByTestId('home-cards');
    expect(within(cards).getByText(tr.cards.openHere).parentElement).toHaveTextContent('3');
    expect(within(cards).getByText(tr.cards.scheduled).parentElement).toHaveTextContent('2');
    expect(within(cards).getByText(tr.cards.openTenant).parentElement).toHaveTextContent('7');
    expect(within(cards).getByText(tr.cards.registry).parentElement).toHaveTextContent('40 / 25');
    expect(screen.getByText(/34 ABC 123/)).toBeInTheDocument();
    expect(screen.getByText(/Ayşe Yılmaz/)).toBeInTheDocument();
    expect(screen.getByText(/06 XYZ 987/)).toBeInTheDocument();
    expect(screen.getByText(/Mehmet Kaya/)).toBeInTheDocument();
  });

  it.each([
    ['openVisitsHere', tr.lists.openVisits, tr.cards.openHere],
    ['openVisitsTenant', undefined, tr.cards.openTenant],
    ['scheduledAppointments', tr.lists.appointments, tr.cards.scheduled],
    ['registry', undefined, tr.cards.registry],
  ])('hides what %s guards when the server omits it', async (key, list, card) => {
    const rest = Object.fromEntries(Object.entries(full).filter(([k]) => k !== key));
    stub(() => json(200, rest));
    renderApp('/');
    await screen.findByTestId('home-cards');
    expect(screen.queryByText(card)).not.toBeInTheDocument();
    if (list) expect(screen.queryByRole('heading', { name: list })).not.toBeInTheDocument();
  });

  it('shows only the quick actions for an empty summary', async () => {
    stub(() => json(200, {}));
    renderApp('/');
    expect(await screen.findByText(tr.quick)).toBeInTheDocument();
    expect(screen.queryByTestId('home-cards')).not.toBeInTheDocument();
    expect(screen.queryByText(tr.lists.openVisits)).not.toBeInTheDocument();
    expect(screen.queryByText(tr.lists.appointments)).not.toBeInTheDocument();
  });

  it('explains empty lists', async () => {
    stub(() =>
      json(200, {
        openVisitsHere: { count: 0, items: [] },
        scheduledAppointments: { count: 0, items: [] },
      }),
    );
    renderApp('/');
    expect(await screen.findByText(tr.lists.noVisits)).toBeInTheDocument();
    expect(screen.getByText(tr.lists.noAppointments)).toBeInTheDocument();
  });

  it('links the check-in button to the intake wizard with the appointment', async () => {
    stub(() => json(200, full), ['visit.read', 'visit.create']);
    renderApp('/');
    const link = await screen.findByRole('link', { name: tr.lists.checkIn });
    expect(link.getAttribute('href')).toContain(`appointmentId=${APPT_ID}`);
    expect(link.getAttribute('href')).toContain('/intake');
  });

  it('shows an error with a retry when the summary cannot load', async () => {
    stub(() => json(500, { code: 'internal' }));
    renderApp('/');
    expect(await screen.findByRole('alert')).toHaveTextContent(tr.error);
    expect(screen.getByRole('button', { name: tr.retry })).toBeInTheDocument();
  });

  it('stacks the cards on narrow screens and spreads them on wide ones', async () => {
    stub(() => json(200, full));
    renderApp('/');
    const cards = await screen.findByTestId('home-cards');
    expect(cards.className).toMatch(/grid-cols-1|grid(?!-cols)/);
    expect(cards.className).toMatch(/min-\[\d+px\]:grid-cols-/);
  });
});

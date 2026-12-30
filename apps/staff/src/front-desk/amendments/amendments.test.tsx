import { resources } from '@ge/i18n';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { refreshWith } from '../../team/fixtures.js';
import { json, LOC_A, renderApp } from '../../testing/render-app.js';

const tr = resources.tr.common;
const a = tr.amendments;
const VISIT_ID = 'bbbbbbbb-2222-4222-8222-bbbbbbbbbbbb';
const VEHICLE_ID = '99999999-9999-4999-8999-999999999999';
const BOTH = ['visit.read', 'visit.amend_closed', 'vehicle.amend_delivered'];

const visitOf = (status: string, plate = '34 ABC 123', odometerKm: number | null = 1200) => ({
  id: VISIT_ID,
  locationId: LOC_A.id,
  customerId: '77777777-7777-4777-8777-777777777777',
  vehicleId: VEHICLE_ID,
  appointmentId: null,
  status,
  customerName: 'Ayşe Yılmaz',
  plate,
  odometerKm,
  odometerUnavailableReason: odometerKm === null ? 'Gösterge bozuk' : null,
  openedAt: '2026-12-30T09:00:00.000Z',
  version: 4,
});

const vehicle = {
  id: VEHICLE_ID,
  plate: '34 ABC 123',
  vin: 'WVWZZZ1JZXW000001',
  make: 'Volkswagen',
  model: 'ID.3',
  year: 2022,
  status: 'active',
  currentCustomer: null,
  vinWarning: false,
  version: 7,
};

interface Options {
  permissions?: string[];
  status?: string;
  failWith?: { status: number; body: unknown };
}

function stub({ permissions = BOTH, status = 'closed', failWith }: Options = {}) {
  const posts: { path: string; body: unknown }[] = [];
  const reads = { visit: 0 };
  vi.stubGlobal(
    'fetch',
    vi.fn<typeof fetch>((input, init) => {
      const raw = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      const { pathname } = new URL(raw, 'http://x');
      const method = init?.method ?? 'GET';
      if (method === 'POST' && pathname === '/api/v1/auth/refresh')
        return Promise.resolve(refreshWith(permissions)());
      if (pathname === '/api/v1/health')
        return Promise.resolve(json(200, { status: 'ok', db: 'up', version: '0' }));
      if (method === 'POST' && pathname.endsWith('/amendments')) {
        posts.push({
          path: pathname.replace('/api/v1/', ''),
          body: JSON.parse(typeof init?.body === 'string' ? init.body : '{}'),
        });
        if (failWith) return Promise.resolve(json(failWith.status, failWith.body));
        return Promise.resolve(
          pathname.startsWith('/api/v1/vehicles/')
            ? json(200, { ...vehicle, plate: '34 XYZ 999', version: 8 })
            : json(200, {
                visit: visitOf('closed', '34 ABC 123', 1500),
                handovers: [],
                timeline: [],
              }),
        );
      }
      if (pathname === `/api/v1/visits/${VISIT_ID}`) {
        reads.visit += 1;
        return Promise.resolve(json(200, { visit: visitOf(status), handovers: [], timeline: [] }));
      }
      if (pathname === `/api/v1/vehicles/${VEHICLE_ID}`) return Promise.resolve(json(200, vehicle));
      if (pathname === `/api/v1/visits/${VISIT_ID}/operations`)
        return Promise.resolve(json(200, { operations: [] }));
      return Promise.resolve(json(404, { code: 'not_found' }));
    }),
  );
  return { posts, reads };
}

async function open(button: string) {
  renderApp(`/visits/${VISIT_ID}`);
  const u = userEvent.setup();
  await u.click(await screen.findByRole('button', { name: button }));
  return u;
}

describe('amend forms', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('hides the actions without the permission and on open or canceled visits', async () => {
    stub({ permissions: ['visit.read'] });
    renderApp(`/visits/${VISIT_ID}`);
    await screen.findByText(/34 ABC 123/);
    expect(screen.queryByRole('button', { name: a.openVisit })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: a.openVehicle })).not.toBeInTheDocument();
  });

  it.each(['open', 'canceled'])('hides the actions on a %s visit', async (status) => {
    stub({ status });
    renderApp(`/visits/${VISIT_ID}`);
    await screen.findByText(/34 ABC 123/);
    expect(screen.queryByRole('button', { name: a.openVisit })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: a.openVehicle })).not.toBeInTheDocument();
  });

  it('shows only the action a custom permission set grants', async () => {
    stub({ permissions: ['visit.read', 'vehicle.amend_delivered'] });
    renderApp(`/visits/${VISIT_ID}`);
    expect(await screen.findByRole('button', { name: a.openVehicle })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: a.openVisit })).not.toBeInTheDocument();
  });

  it('requires a reason and posts only the changed visit fields with old and new values', async () => {
    const { posts, reads } = stub();
    const u = await open(a.openVisit);
    const submit = screen.getByRole('button', { name: a.submit });
    expect(submit).toBeDisabled();
    const km = screen.getByLabelText(a.fields.odometerKm);
    await u.clear(km);
    await u.type(km, '1500');
    expect(submit).toBeDisabled();
    expect(screen.getByRole('list', { name: a.changes })).toHaveTextContent(
      `${a.fields.odometerKm}: 1200 → 1500`,
    );
    await u.type(screen.getByLabelText(a.reason), '  Yanlış girilmiş  ');
    const before = reads.visit;
    await u.click(submit);
    await screen.findByText(a.saved);
    expect(posts).toEqual([
      {
        path: `visits/${VISIT_ID}/amendments`,
        body: { version: 4, reason: 'Yanlış girilmiş', odometerKm: 1500 },
      },
    ]);
    await waitFor(() => expect(reads.visit).toBeGreaterThan(before));
  });

  it('posts only the changed vehicle fields and refreshes the visit', async () => {
    const { posts, reads } = stub();
    const u = await open(a.openVehicle);
    const plate = await screen.findByLabelText(a.fields.plate);
    expect(screen.getByRole('button', { name: a.submit })).toBeDisabled();
    await u.clear(plate);
    await u.type(plate, '34 XYZ 999');
    expect(screen.getByRole('list', { name: a.changes })).toHaveTextContent(
      `${a.fields.plate}: 34 ABC 123 → 34 XYZ 999`,
    );
    await u.type(screen.getByLabelText(a.reason), 'Plaka yanlış yazılmış');
    const before = reads.visit;
    await u.click(screen.getByRole('button', { name: a.submit }));
    await screen.findByText(a.saved);
    expect(posts).toEqual([
      {
        path: `vehicles/${VEHICLE_ID}/amendments`,
        body: { version: 7, reason: 'Plaka yanlış yazılmış', plate: '34 XYZ 999' },
      },
    ]);
    await waitFor(() => expect(reads.visit).toBeGreaterThan(before));
  });

  it('keeps submit disabled when nothing changed even with a reason', async () => {
    stub();
    const u = await open(a.openVehicle);
    await u.type(await screen.findByLabelText(a.reason), 'Neden');
    expect(screen.getByRole('button', { name: a.submit })).toBeDisabled();
  });

  it.each([
    ['visit', a.openVisit, 409, 'version_conflict'],
    ['visit', a.openVisit, 403, 'wrong_location'],
    ['visit', a.openVisit, 400, 'no_change'],
    ['visit', a.openVisit, 409, 'visit_not_closed'],
    ['vehicle', a.openVehicle, 409, 'vin_taken'],
    ['vehicle', a.openVehicle, 409, 'vehicle_not_delivered'],
    ['vehicle', a.openVehicle, 409, 'version_conflict'],
  ] as const)('shows the %s error %s', async (kind, button, status, code) => {
    stub({ failWith: { status, body: { code } } });
    const u = await open(button);
    if (kind === 'visit') {
      const km = screen.getByLabelText(a.fields.odometerKm);
      await u.clear(km);
      await u.type(km, '1500');
    } else {
      const model = await screen.findByLabelText(a.fields.model);
      await u.clear(model);
      await u.type(model, 'ID.4');
    }
    await u.type(screen.getByLabelText(a.reason), 'Neden');
    await u.click(screen.getByRole('button', { name: a.submit }));
    expect(await screen.findByRole('alert')).toHaveTextContent(a.errors[code]);
  });
});

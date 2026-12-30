import { resources } from '@ge/i18n';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { refreshWith } from '../../team/fixtures.js';
import { json, LOC_A, renderApp } from '../../testing/render-app.js';

const tr = resources.tr.common;
const c = tr.closure;
const VISIT_ID = 'bbbbbbbb-2222-4222-8222-bbbbbbbbbbbb';
const visitOf = (status = 'open') => ({
  id: VISIT_ID,
  locationId: LOC_A.id,
  customerId: '77777777-7777-4777-8777-777777777777',
  vehicleId: '99999999-9999-4999-8999-999999999999',
  appointmentId: null,
  status,
  customerName: 'Ayşe Yılmaz',
  plate: '34 ABC 123',
  odometerKm: 1200,
  odometerUnavailableReason: null,
  openedAt: '2026-12-30T09:00:00.000Z',
  version: 4,
});
const item = (status: string) => ({
  id: `i-${status}`,
  label: 'Kontrol',
  labels: { tr: 'Kontrol', en: 'Check', es: 'Control' },
  status,
  reason: null,
  version: 1,
  updatedBy: null,
  updatedAt: null,
});
const operationWith = (items: unknown[], voidedAt: string | null = null) => ({
  id: 'dddddddd-4444-4444-8444-dddddddddddd',
  visitId: VISIT_ID,
  kind: 'free',
  templateRevisionId: null,
  title: 'Far ayarı',
  titles: null,
  note: null,
  createdBy: 'Ayşe Usta',
  createdAt: '2026-12-30T09:05:00.000Z',
  voidedAt,
  version: 1,
  items,
  parts: [],
});

interface Options {
  permissions?: string[];
  status?: string;
  items?: unknown[];
  failWith?: { status: number; body: unknown };
}

function stub({
  permissions = ['visit.read', 'visit.close', 'visit.cancel'],
  status = 'open',
  items = [],
  failWith,
}: Options = {}) {
  const posts: { path: string; body: unknown }[] = [];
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
      if (method === 'POST' && pathname.startsWith(`/api/v1/visits/${VISIT_ID}/`)) {
        posts.push({
          path: pathname.split('/').pop() ?? '',
          body: JSON.parse(typeof init?.body === 'string' ? init.body : '{}'),
        });
        if (failWith) return Promise.resolve(json(failWith.status, failWith.body));
        return Promise.resolve(json(200, detail('closed')));
      }
      if (pathname === `/api/v1/visits/${VISIT_ID}`)
        return Promise.resolve(json(200, detail(status)));
      if (pathname === `/api/v1/visits/${VISIT_ID}/operations`)
        return Promise.resolve(
          json(200, {
            operations: [
              operationWith(items),
              operationWith([item('pending')], '2026-12-30T10:00:00.000Z'),
            ],
          }),
        );
      return Promise.resolve(json(404, { code: 'not_found' }));
    }),
  );
  return posts;
}

function detail(status: string) {
  return {
    visit: visitOf(status),
    handovers: [
      {
        kind: 'dropoff',
        name: 'Mehmet Getiren',
        phone: null,
        nationalIdMasked: null,
        staffName: 'Ayşe Usta',
        occurredAt: '2026-12-30T09:00:00.000Z',
      },
    ],
    timeline: [],
  };
}

async function openHandover() {
  renderApp(`/visits/${VISIT_ID}`);
  const u = userEvent.setup();
  await u.click(await screen.findByRole('tab', { name: tr.frontDesk.visits.tabs.handover }));
  return u;
}

describe('close and cancel forms', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('says nothing is pending and posts the close request', async () => {
    const posts = stub({ items: [item('done')] });
    const u = await openHandover();
    expect(await screen.findByText(c.noPending)).toBeInTheDocument();
    expect(screen.queryByLabelText(c.pendingReason)).not.toBeInTheDocument();
    expect(screen.getByLabelText(c.pickupName)).toHaveValue('Mehmet Getiren');
    const submit = screen.getByRole('button', { name: c.submitClose });
    expect(submit).toBeDisabled();
    await u.type(screen.getByLabelText(c.resultSummary), '  Bakım tamam  ');
    await u.click(submit);
    await screen.findByText(c.closed);
    expect(posts).toEqual([
      {
        path: 'close',
        body: { version: 4, resultSummary: 'Bakım tamam', pickupName: 'Mehmet Getiren' },
      },
    ]);
    expect(screen.getByRole('tab', { name: tr.frontDesk.visits.tabs.timeline })).toHaveAttribute(
      'aria-selected',
      'true',
    );
  });

  it('asks for a reason only when items are pending and sends it', async () => {
    const posts = stub({ items: [item('pending')] });
    const u = await openHandover();
    expect(await screen.findByText(/1 bekleyen madde var/)).toBeInTheDocument();
    const submit = screen.getByRole('button', { name: c.submitClose });
    await u.type(screen.getByLabelText(c.resultSummary), 'Bitti');
    expect(submit).toBeDisabled();
    await u.type(screen.getByLabelText(c.pendingReason), 'Parça yok');
    await u.click(submit);
    await screen.findByText(c.closed);
    expect(posts[0]?.body).toEqual({
      version: 4,
      resultSummary: 'Bitti',
      pickupName: 'Mehmet Getiren',
      pendingItemsReason: 'Parça yok',
    });
  });

  it('keeps submit disabled for whitespace-only text', async () => {
    stub();
    const u = await openHandover();
    await u.type(await screen.findByLabelText(c.resultSummary), '   ');
    expect(screen.getByRole('button', { name: c.submitClose })).toBeDisabled();
  });

  it('cancels with a reason', async () => {
    const posts = stub();
    const u = await openHandover();
    await u.click(await screen.findByRole('button', { name: c.modeCancel }));
    const submit = screen.getByRole('button', { name: c.submitCancel });
    expect(submit).toBeDisabled();
    await u.type(screen.getByLabelText(c.cancelReason), 'Müşteri vazgeçti');
    await u.click(submit);
    await screen.findByText(c.canceled);
    expect(posts).toEqual([
      { path: 'cancel', body: { version: 4, cancellationReason: 'Müşteri vazgeçti' } },
    ]);
  });

  it('shows the warn callout and no form without the keys', async () => {
    stub({ permissions: ['visit.read'] });
    await openHandover();
    expect(await screen.findByText(c.noPermission)).toBeInTheDocument();
    expect(screen.queryByLabelText(c.resultSummary)).not.toBeInTheDocument();
  });

  it('shows the locked message for a closed visit', async () => {
    stub({ status: 'closed' });
    await openHandover();
    expect(await screen.findByText(c.locked)).toBeInTheDocument();
    expect(screen.queryByLabelText(c.resultSummary)).not.toBeInTheDocument();
  });

  it.each([
    ['pending_reason_required', 400, c.errors.pending_reason_required],
    ['version_conflict', 409, c.errors.version_conflict],
  ])('shows %s and keeps the form', async (code, status, message) => {
    stub({ failWith: { status, body: { code } } });
    const u = await openHandover();
    await u.type(await screen.findByLabelText(c.resultSummary), 'Bitti');
    await u.click(screen.getByRole('button', { name: c.submitClose }));
    expect(await screen.findByText(message)).toBeInTheDocument();
    expect(screen.getByLabelText(c.resultSummary)).toHaveValue('Bitti');
  });
});

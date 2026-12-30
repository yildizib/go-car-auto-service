import { resources } from '@ge/i18n';
import { act, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { refreshWith } from '../team/fixtures.js';
import { json, renderApp } from '../testing/render-app.js';
import { localDayRangeUtc } from '../time/local-time.js';

const tr = resources.tr.common;
const a = tr.audit;
const ACTOR = '55555555-5555-4555-8555-555555555555';
const REQUEST_ID = 'cccccccc-3333-4333-8333-cccccccccccc';

const event = (n: number, extra: Record<string, unknown> = {}) => ({
  id: `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
  occurredAt: `2026-12-30T09:${String(60 - n).padStart(2, '0')}:00.000Z`,
  action: n === 1 ? 'visit.amended' : 'customer.update',
  actorUserId: ACTOR,
  actorName: 'Ayşe Usta',
  locationId: null,
  subjectType: 'visit',
  subjectId: 'bbbbbbbb-2222-4222-8222-bbbbbbbbbbbb',
  before: { odometerKm: 1200 },
  after: { odometerKm: 1500 },
  reason: 'Yanlış girilmiş',
  requestId: REQUEST_ID,
  ...extra,
});

function stubViewport(wide: boolean) {
  vi.stubGlobal('matchMedia', (query: string) => ({
    media: query,
    matches: wide,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
}

function stub(permissions: string[] = ['audit.read']) {
  const queries: URLSearchParams[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn<typeof fetch>((input, init) => {
      const raw = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      const url = new URL(raw, 'http://x');
      if (init?.method === 'POST' && url.pathname === '/api/v1/auth/refresh')
        return Promise.resolve(refreshWith(permissions)());
      if (url.pathname === '/api/v1/health')
        return Promise.resolve(json(200, { status: 'ok', db: 'up', version: '0' }));
      if (url.pathname === '/api/v1/audit') {
        queries.push(url.searchParams);
        return Promise.resolve(
          url.searchParams.get('cursor')
            ? json(200, { items: [event(3)], nextCursor: null })
            : json(200, { items: [event(1), event(2)], nextCursor: 'next-page' }),
        );
      }
      const match = /^\/api\/v1\/audit\/(.+)$/.exec(url.pathname);
      if (match) return Promise.resolve(json(200, event(Number(match[1]?.slice(-12)))));
      return Promise.resolve(json(404, { code: 'not_found' }));
    }),
  );
  return queries;
}

describe('audit screen', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('shows a permission callout and requests nothing without audit.read', async () => {
    const queries = stub(['visit.read']);
    renderApp('/audit');
    expect(await screen.findByText(a.noPermission)).toBeInTheDocument();
    expect(queries).toHaveLength(0);
  });

  it('lists events and shows before, after, reason, request id and actor in the detail', async () => {
    stub();
    stubViewport(true);
    renderApp('/audit');
    const u = userEvent.setup();
    await u.click(await screen.findByRole('button', { name: /visit\.amended/ }));
    const detail = await screen.findByRole('region', { name: a.detail });
    expect(within(detail).getByText('Ayşe Usta')).toBeInTheDocument();
    expect(within(detail).getByText(a.before)).toBeInTheDocument();
    expect(within(detail).getByText(/"odometerKm": 1200/)).toBeInTheDocument();
    expect(within(detail).getByText(/"odometerKm": 1500/)).toBeInTheDocument();
    expect(within(detail).getByText('Yanlış girilmiş')).toBeInTheDocument();
    expect(within(detail).getByText(REQUEST_ID)).toBeInTheDocument();
  });

  it('sends the local day range as UTC and the action filter', async () => {
    const queries = stub();
    stubViewport(true);
    renderApp('/audit');
    const u = userEvent.setup();
    await screen.findByRole('button', { name: /visit\.amended/ });
    await u.type(screen.getByLabelText(a.filters.from), '2026-12-29');
    await u.type(screen.getByLabelText(a.filters.to), '2026-12-30');
    await u.type(screen.getByLabelText(a.filters.action), 'visit.*');
    await u.click(screen.getByRole('button', { name: a.filters.apply }));
    await screen.findByRole('button', { name: /visit\.amended/ });
    const last = queries.at(-1);
    expect(last?.get('from')).toBe(localDayRangeUtc('2026-12-29').from);
    expect(last?.get('to')).toBe(localDayRangeUtc('2026-12-30').to);
    expect(last?.get('action')).toBe('visit.*');
  });

  it('filters by the record id and by the actor picked in the detail', async () => {
    const queries = stub();
    stubViewport(true);
    renderApp('/audit');
    const u = userEvent.setup();
    await u.click(await screen.findByRole('button', { name: /visit\.amended/ }));
    await u.click(await screen.findByRole('button', { name: a.byActor }));
    await screen.findByRole('button', { name: /visit\.amended/ });
    expect(queries.at(-1)?.get('actorId')).toBe(ACTOR);
    await u.type(screen.getByLabelText(a.filters.record), 'bbbbbbbb-2222-4222-8222-bbbbbbbbbbbb');
    await u.click(screen.getByRole('button', { name: a.filters.apply }));
    await vi.waitFor(() =>
      expect(queries.at(-1)?.get('subjectId')).toBe('bbbbbbbb-2222-4222-8222-bbbbbbbbbbbb'),
    );
  });

  it('loads more with the next cursor and appends the rows', async () => {
    const queries = stub();
    stubViewport(true);
    renderApp('/audit');
    const u = userEvent.setup();
    await screen.findAllByRole('button', { name: /customer\.update|visit\.amended/ });
    expect(screen.getAllByRole('button', { name: /customer\.update|visit\.amended/ })).toHaveLength(
      2,
    );
    await u.click(screen.getByRole('button', { name: a.loadMore }));
    await vi.waitFor(() =>
      expect(
        screen.getAllByRole('button', { name: /customer\.update|visit\.amended/ }),
      ).toHaveLength(3),
    );
    expect(queries.at(-1)?.get('cursor')).toBe('next-page');
    expect(screen.queryByRole('button', { name: a.loadMore })).not.toBeInTheDocument();
  });

  it('shows the list, then the detail with a back button, on a narrow screen', async () => {
    stub();
    stubViewport(false);
    renderApp('/audit');
    const u = userEvent.setup();
    await u.click(await screen.findByRole('button', { name: /visit\.amended/ }));
    await screen.findByRole('region', { name: a.detail });
    expect(screen.queryByRole('button', { name: /customer\.update/ })).not.toBeInTheDocument();
    await act(() => u.click(screen.getByRole('button', { name: a.back })));
    expect(await screen.findByRole('button', { name: /customer\.update/ })).toBeInTheDocument();
  });
});

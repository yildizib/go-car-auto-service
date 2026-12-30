import { resources } from '@ge/i18n';
import { act, renderHook, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { bodiesOf, json, renderApp, session, stubApi } from '../testing/render-app.js';
import { useCountdown } from './use-countdown.js';

const tr = resources.tr.common;
const REFRESH = 'POST /api/v1/platform/auth/refresh';
const SESSIONS = 'GET /api/v1/platform/support/sessions';
const TENANT_ID = '88888888-8888-4888-8888-888888888888';
const SESSION_ID = '99999999-9999-4999-8999-999999999999';
const BASE = `/api/v1/platform/support/sessions/${SESSION_ID}`;

const tenant = {
  id: TENANT_ID,
  name: 'Go Electric Kadıköy',
  status: 'active',
  defaultLocale: 'tr',
  locationCount: 1,
  activeUserCount: 2,
  createdAt: '2026-12-01T10:00:00.000Z',
};

const active = (expiresAt = new Date(Date.now() + 3_600_000).toISOString()) => ({
  id: SESSION_ID,
  tenantId: TENANT_ID,
  tenantName: tenant.name,
  reason: 'Müşteri şikayeti inceleme',
  createdAt: new Date().toISOString(),
  expiresAt,
  endedAt: null,
  state: 'active',
});

const urlOf = (input: Parameters<typeof fetch>[0]) =>
  typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;

const signedIn = { [REFRESH]: () => json(200, session()) };

describe('useCountdown', () => {
  afterEach(() => vi.useRealTimers());

  it('counts down and flips to expired at zero', () => {
    vi.useFakeTimers();
    const expiresAt = new Date(Date.now() + 3_000).toISOString();
    const { result } = renderHook(() => useCountdown(expiresAt));
    expect(result.current).toMatchObject({ expired: false, remainingMs: 3_000 });
    act(() => void vi.advanceTimersByTime(3_000));
    expect(result.current).toMatchObject({ expired: true, remainingMs: 0 });
  });
});

describe('support screens', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('start stays disabled until a tenant and a long enough reason are given', async () => {
    const mock = stubApi({
      ...signedIn,
      'GET /api/v1/platform/tenants': () => json(200, [tenant]),
      [SESSIONS]: () => json(200, []),
      'POST /api/v1/platform/support/sessions': () => json(201, active()),
      [`GET ${BASE}/tenant`]: () => json(200, tenant),
    });
    renderApp('/admin/support');
    const u = userEvent.setup();
    const start = await screen.findByRole('button', { name: tr.admin.support.start.submit });
    expect(start).toBeDisabled();
    await u.selectOptions(await screen.findByLabelText(tr.admin.support.start.tenant), TENANT_ID);
    await u.type(screen.getByLabelText(tr.admin.support.start.reason), 'kısa');
    expect(start).toBeDisabled();
    await u.type(screen.getByLabelText(tr.admin.support.start.reason), ' ama yeterince uzun');
    expect(start).toBeEnabled();
    await u.click(start);
    await waitFor(() =>
      expect(bodiesOf(mock, 'POST /api/v1/platform/support/sessions')).toEqual([
        { tenantId: TENANT_ID, reason: 'kısa ama yeterince uzun', durationMinutes: 60 },
      ]),
    );
  });

  it('lists sessions with their state badge', async () => {
    stubApi({
      ...signedIn,
      'GET /api/v1/platform/tenants': () => json(200, [tenant]),
      [SESSIONS]: () =>
        json(200, [
          active(),
          { ...active(), id: 'a'.repeat(8) + '-aaaa-4aaa-8aaa-' + 'a'.repeat(12), state: 'ended' },
        ]),
    });
    renderApp('/admin/support');
    expect(await screen.findByText(tr.admin.support.state.active)).toBeInTheDocument();
    expect(screen.getByText(tr.admin.support.state.ended)).toBeInTheDocument();
  });

  it('shows the banner, the tenant and read-only tabs without any form control', async () => {
    stubApi({
      ...signedIn,
      [SESSIONS]: () => json(200, [active()]),
      [`GET ${BASE}/tenant`]: () => json(200, tenant),
      [`GET ${BASE}/locations`]: () =>
        json(200, [
          {
            id: 'l1',
            name: 'Merkez Şube',
            timeZone: 'Europe/Istanbul',
            status: 'active',
            version: 1,
          },
        ]),
      [`GET ${BASE}/users`]: () =>
        json(200, [
          {
            membershipId: 'm1',
            userId: 'u1',
            loginName: 'ayse',
            displayName: 'Ayşe Usta',
            status: 'active',
            roleIds: [],
            locationIds: [],
            mustChangePassword: false,
            version: 1,
          },
        ]),
    });
    renderApp(`/admin/support/${SESSION_ID}`);
    const u = userEvent.setup();
    expect(await screen.findByText('Müşteri şikayeti inceleme')).toBeInTheDocument();
    expect(await screen.findAllByText(tenant.name)).not.toHaveLength(0);
    await u.click(screen.getByRole('tab', { name: tr.admin.support.tabs.locations }));
    expect(await screen.findByText('Merkez Şube')).toBeInTheDocument();
    await u.click(screen.getByRole('tab', { name: tr.admin.support.tabs.users }));
    expect(await screen.findByText('Ayşe Usta')).toBeInTheDocument();
    const region = screen.getByRole('tabpanel');
    expect(region.querySelector('form, input, textarea, select')).toBeNull();
  });

  it('renders visits and audit rows from the session reads', async () => {
    stubApi({
      ...signedIn,
      [SESSIONS]: () => json(200, [active()]),
      [`GET ${BASE}/tenant`]: () => json(200, tenant),
      [`GET ${BASE}/visits`]: () =>
        json(200, [
          {
            id: 'v1',
            locationId: 'l1',
            customerId: 'c1',
            vehicleId: 've1',
            appointmentId: null,
            status: 'open',
            customerName: 'Mehmet Kaya',
            plate: '34 ABC 123',
            odometerKm: null,
            odometerUnavailableReason: null,
            openedAt: '2026-12-02T09:00:00.000Z',
            version: 1,
          },
        ]),
      [`GET ${BASE}/audit`]: () =>
        json(200, {
          items: [
            {
              id: 'e1',
              occurredAt: '2026-12-02T09:00:00.000Z',
              action: 'visit.opened',
              actorUserId: null,
              actorName: null,
              locationId: null,
              subjectType: 'visit',
              subjectId: 'v1',
              before: null,
              after: null,
              reason: null,
              requestId: null,
            },
          ],
          nextCursor: null,
        }),
    });
    renderApp(`/admin/support/${SESSION_ID}`);
    const u = userEvent.setup();
    await u.click(await screen.findByRole('tab', { name: tr.admin.support.tabs.visits }));
    expect(await screen.findByText(/Mehmet Kaya/)).toBeInTheDocument();
    await u.click(screen.getByRole('tab', { name: tr.admin.support.tabs.audit }));
    expect(await screen.findByText('visit.opened')).toBeInTheDocument();
  });

  it('End calls the end endpoint', async () => {
    const mock = stubApi({
      ...signedIn,
      [SESSIONS]: () => json(200, [active()]),
      [`GET ${BASE}/tenant`]: () => json(200, tenant),
      [`POST /api/v1/platform/support/sessions/${SESSION_ID}/end`]: () =>
        json(200, { ...active(), state: 'ended', endedAt: new Date().toISOString() }),
    });
    renderApp(`/admin/support/${SESSION_ID}`);
    const u = userEvent.setup();
    await u.click(await screen.findByRole('button', { name: tr.admin.support.banner.end }));
    await waitFor(() =>
      expect(
        mock.mock.calls.some(
          ([i, init]) =>
            init?.method === 'POST' &&
            urlOf(i) === `/api/v1/platform/support/sessions/${SESSION_ID}/end`,
        ),
      ).toBe(true),
    );
  });

  it('an inactive-session 403 shows the translated message', async () => {
    stubApi({
      ...signedIn,
      [SESSIONS]: () => json(200, [active()]),
      [`GET ${BASE}/tenant`]: () => json(403, { code: 'support_session_inactive' }),
    });
    renderApp(`/admin/support/${SESSION_ID}`);
    expect(await screen.findByRole('alert')).toHaveTextContent(tr.admin.support.error.inactive);
  });

  it('after expiry it stops reading and shows the expired message', async () => {
    const mock = stubApi({
      ...signedIn,
      [SESSIONS]: () => json(200, [active(new Date(Date.now() + 1_500).toISOString())]),
      [`GET ${BASE}/tenant`]: () => json(200, tenant),
    });
    renderApp(`/admin/support/${SESSION_ID}`);
    expect(await screen.findByText('Müşteri şikayeti inceleme')).toBeInTheDocument();
    const reads = () => mock.mock.calls.filter(([i]) => urlOf(i).startsWith(`${BASE}/`)).length;
    expect(
      await screen.findByText(tr.admin.support.expired, {}, { timeout: 4_000 }),
    ).toBeInTheDocument();
    const before = reads();
    await new Promise((r) => setTimeout(r, 300));
    expect(reads()).toBe(before);
    expect(screen.queryByRole('tab')).toBeNull();
  });
});

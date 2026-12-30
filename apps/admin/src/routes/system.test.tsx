import { resources } from '@ge/i18n';
import { screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { json, renderApp, session, stubApi } from '../testing/render-app.js';

const tr = resources.tr.common.admin.system;
const REFRESH = 'POST /api/v1/platform/auth/refresh';
const HEALTH = 'GET /api/v1/platform/system-health';

const meter = (free: number, total: number) => ({
  freeBytes: free,
  totalBytes: total,
  freePercent: total === 0 ? 0 : (free / total) * 100,
});
const health = (over: Record<string, unknown> = {}) => ({
  state: 'ok',
  since: '2027-01-10T01:00:00.000Z',
  generatedAt: '2027-01-10T02:00:00.000Z',
  dump: { lastOkAt: '2027-01-10T01:30:00.000Z', ageHours: 0.5, bytes: 1024 },
  offsite: {
    enabled: true,
    lastOkAt: '2027-01-10T01:40:00.000Z',
    ageHours: 0.4,
    lastError: null,
  },
  disk: { backup: meter(75, 100), media: meter(50, 100), data: meter(10, 100) },
  ...over,
});

async function open(body: unknown) {
  stubApi({ [REFRESH]: () => json(200, session()), [HEALTH]: () => json(200, body) });
  renderApp('/admin/system');
  await screen.findByRole('heading', { name: tr.title });
}

describe('admin System page', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('ok shows the ok badge and three meters with the used percent', async () => {
    await open(health());
    expect(await screen.findByText(tr.state.ok)).toBeInTheDocument();
    const meters = screen.getAllByRole('meter');
    expect(meters.map((m) => m.getAttribute('aria-valuenow'))).toEqual(['25', '50', '90']);
    expect(screen.getByRole('meter', { name: tr.disk.backup })).toBeInTheDocument();
    expect(screen.getByRole('meter', { name: tr.disk.media })).toBeInTheDocument();
    expect(screen.getByRole('meter', { name: tr.disk.data })).toBeInTheDocument();
  });

  it('dump_failed shows the failure state', async () => {
    await open(health({ state: 'dump_failed' }));
    expect(await screen.findByText(tr.state.dump_failed)).toBeInTheDocument();
  });

  it('offsite errors are shown as text', async () => {
    await open(
      health({
        state: 'offsite_failed',
        offsite: { enabled: true, lastOkAt: null, ageHours: null, lastError: 'ssh refused' },
      }),
    );
    expect(await screen.findByText(tr.state.offsite_failed)).toBeInTheDocument();
    expect(screen.getByText('ssh refused')).toBeInTheDocument();
  });

  it('unknown shows the message and no meters', async () => {
    await open(
      health({
        state: 'unknown',
        since: null,
        generatedAt: null,
        dump: { lastOkAt: null, ageHours: null, bytes: null },
        offsite: { enabled: false, lastOkAt: null, ageHours: null, lastError: null },
        disk: { backup: meter(0, 0), media: meter(0, 0), data: meter(0, 0) },
      }),
    );
    expect(await screen.findByText(tr.unknown)).toBeInTheDocument();
    expect(screen.queryAllByRole('meter')).toHaveLength(0);
  });

  it('unknown state with a readable status file (no alert state yet) still shows the meters', async () => {
    await open(health({ state: 'unknown', since: null }));
    expect(await screen.findByText(tr.unknown)).toBeInTheDocument();
    expect(screen.getAllByRole('meter')).toHaveLength(3);
  });

  it('a disabled off-site copy says so', async () => {
    await open(
      health({ offsite: { enabled: false, lastOkAt: null, ageHours: null, lastError: null } }),
    );
    expect(await screen.findByText(tr.offsiteDisabled)).toBeInTheDocument();
  });

  it('a disk with no total renders no NaN', async () => {
    await open(health({ disk: { backup: meter(0, 0), media: meter(50, 100), data: meter(1, 4) } }));
    await screen.findByText(tr.state.ok);
    expect(document.body.textContent).not.toMatch(/NaN/u);
    expect(screen.getAllByRole('meter')).toHaveLength(2);
    expect(screen.getByText(tr.disk.unavailable)).toBeInTheDocument();
  });
});

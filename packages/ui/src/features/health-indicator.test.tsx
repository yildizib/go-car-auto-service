import { resources } from '@ge/i18n';
import { screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { HealthIndicator } from './health-indicator.js';
import { json, renderWithProviders } from '../testing/test-utils.js';

const tr = resources.tr.common;

describe('HealthIndicator', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('shows the ready badge when the database is up', async () => {
    vi.stubGlobal('fetch', () =>
      Promise.resolve(json(200, { status: 'ok', db: 'up', version: '1' })),
    );
    renderWithProviders(<HealthIndicator />);
    expect(await screen.findByText(tr.status.ok)).toHaveAttribute('data-tone', 'ok');
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('shows an alert banner when the API answers 503', async () => {
    vi.stubGlobal('fetch', () =>
      Promise.resolve(json(503, { status: 'degraded', db: 'down', version: '1' })),
    );
    renderWithProviders(<HealthIndicator />);
    expect(await screen.findByRole('alert')).toHaveTextContent(tr.status.unavailable);
  });

  it('shows an alert banner on a network error', async () => {
    vi.stubGlobal('fetch', () => Promise.reject(new TypeError('Failed to fetch')));
    renderWithProviders(<HealthIndicator />);
    expect(await screen.findByRole('alert')).toHaveTextContent(tr.status.unavailable);
  });
});

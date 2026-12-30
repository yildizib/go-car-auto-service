import { resources } from '@ge/i18n';
import { act, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { refreshWith } from '../team/fixtures.js';
import { json, renderApp } from '../testing/render-app.js';

const tr = resources.tr.common;

/** A controllable `matchMedia`: `setWide` flips the match and notifies listeners like a resize. */
function stubViewport(initialWide: boolean) {
  let wide = initialWide;
  const listeners = new Set<() => void>();
  vi.stubGlobal('matchMedia', (query: string) => ({
    media: query,
    get matches() {
      return wide;
    },
    addEventListener: (_: string, fn: () => void) => listeners.add(fn),
    removeEventListener: (_: string, fn: () => void) => listeners.delete(fn),
  }));
  return (next: boolean) => {
    wide = next;
    act(() => listeners.forEach((fn) => fn()));
  };
}

function stubApi() {
  vi.stubGlobal(
    'fetch',
    vi.fn<typeof fetch>((input, init) => {
      const raw = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      const { pathname } = new URL(raw, 'http://x');
      if (init?.method === 'POST' && pathname === '/api/v1/auth/refresh')
        return Promise.resolve(refreshWith(['visit.read', 'customer.read', 'location.manage'])());
      if (pathname === '/api/v1/health')
        return Promise.resolve(json(200, { status: 'ok', db: 'up', version: '0' }));
      return Promise.resolve(json(200, []));
    }),
  );
}

describe('responsive shell', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('shows the grouped sidebar and no bottom navigation on a wide screen', async () => {
    stubViewport(true);
    stubApi();
    renderApp('/visits');
    expect(await screen.findByRole('navigation', { name: tr.frontDesk.nav.label })).toBeVisible();
    expect(
      screen.queryByRole('navigation', { name: tr.frontDesk.nav.bottomLabel }),
    ).not.toBeInTheDocument();
  });

  it('swaps the sidebar for the bottom navigation on a narrow screen and back when resized', async () => {
    const setWide = stubViewport(false);
    stubApi();
    renderApp('/visits');
    const bottom = await screen.findByRole('navigation', { name: tr.frontDesk.nav.bottomLabel });
    expect(
      screen.queryByRole('navigation', { name: tr.frontDesk.nav.label }),
    ).not.toBeInTheDocument();
    expect(within(bottom).getByRole('link', { name: tr.frontDesk.nav.visits })).toHaveAttribute(
      'aria-current',
      'page',
    );
    expect(within(bottom).getAllByRole('link')).toHaveLength(3);

    setWide(true);
    expect(await screen.findByRole('navigation', { name: tr.frontDesk.nav.label })).toBeVisible();
    expect(
      screen.queryByRole('navigation', { name: tr.frontDesk.nav.bottomLabel }),
    ).not.toBeInTheDocument();
  });
});

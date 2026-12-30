import { resources } from '@ge/i18n';
import { screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { refreshWith } from '../team/fixtures.js';
import { json, renderApp } from '../testing/render-app.js';

const tr = resources.tr.common;

describe('sidebar navigation', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('groups the links and highlights the current page', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn<typeof fetch>((input, init) => {
        const raw =
          typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
        const { pathname } = new URL(raw, 'http://x');
        if (init?.method === 'POST' && pathname === '/api/v1/auth/refresh')
          return Promise.resolve(refreshWith(['visit.read', 'customer.read', 'location.manage'])());
        if (pathname === '/api/v1/health')
          return Promise.resolve(json(200, { status: 'ok', db: 'up', version: '0' }));
        return Promise.resolve(json(200, { visits: [] }));
      }),
    );
    renderApp('/visits');
    const nav = await screen.findByRole('navigation', { name: tr.frontDesk.nav.label });
    expect(within(nav).getByText(tr.frontDesk.nav.groupOperations)).toBeInTheDocument();
    expect(within(nav).getByText(tr.frontDesk.nav.groupManagement)).toBeInTheDocument();
    expect(within(nav).getByRole('link', { name: tr.frontDesk.nav.visits })).toHaveAttribute(
      'aria-current',
      'page',
    );
    expect(within(nav).getByRole('link', { name: tr.frontDesk.nav.customers })).not.toHaveAttribute(
      'aria-current',
    );
  });

  it('shows the audit link to any role holding audit.read, in the sidebar and the bottom bar', async () => {
    for (const wide of [true, false]) {
      vi.stubGlobal('matchMedia', (query: string) => ({
        media: query,
        matches: wide,
        addEventListener: () => undefined,
        removeEventListener: () => undefined,
      }));
      vi.stubGlobal(
        'fetch',
        vi.fn<typeof fetch>((input, init) => {
          const raw =
            typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
          const { pathname } = new URL(raw, 'http://x');
          if (init?.method === 'POST' && pathname === '/api/v1/auth/refresh')
            return Promise.resolve(refreshWith(['visit.read', 'audit.read'])());
          if (pathname === '/api/v1/health')
            return Promise.resolve(json(200, { status: 'ok', db: 'up', version: '0' }));
          return Promise.resolve(json(200, { visits: [] }));
        }),
      );
      const { unmount } = renderApp('/visits');
      const nav = await screen.findByRole('navigation', {
        name: wide ? tr.frontDesk.nav.label : tr.frontDesk.nav.bottomLabel,
      });
      expect(within(nav).getByRole('link', { name: tr.audit.nav })).toBeInTheDocument();
      unmount();
    }
  });

  it('hides the audit link without audit.read', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn<typeof fetch>((input, init) => {
        const raw =
          typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
        const { pathname } = new URL(raw, 'http://x');
        if (init?.method === 'POST' && pathname === '/api/v1/auth/refresh')
          return Promise.resolve(refreshWith(['visit.read', 'user.manage'])());
        if (pathname === '/api/v1/health')
          return Promise.resolve(json(200, { status: 'ok', db: 'up', version: '0' }));
        return Promise.resolve(json(200, { visits: [] }));
      }),
    );
    renderApp('/visits');
    const nav = await screen.findByRole('navigation', { name: tr.frontDesk.nav.label });
    expect(within(nav).queryByRole('link', { name: tr.audit.nav })).not.toBeInTheDocument();
  });
});

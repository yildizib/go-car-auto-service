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
});

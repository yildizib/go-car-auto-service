import { createI18n, resources } from '@ge/i18n';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import { I18nextProvider } from 'react-i18next';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Shell } from './shell.js';

const tr = resources.tr.common;
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

function renderShell() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <I18nextProvider i18n={createI18n('tr')}>
      <QueryClientProvider client={client}>
        <Shell>
          <p>content</p>
        </Shell>
      </QueryClientProvider>
    </I18nextProvider>,
  );
}

describe('admin Shell', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('shows the admin title, language switcher, ok badge and page content', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(json(200, { status: 'ok', db: 'up', version: '0.0.0' })),
    );
    renderShell();
    expect(screen.getByRole('heading', { name: tr.app.adminTitle })).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: tr.language.label })).toBeInTheDocument();
    expect(await screen.findByText(tr.status.ok)).toBeInTheDocument();
    expect(screen.getByText('content')).toBeInTheDocument();
  });

  it('shows the unavailable banner instead of a blank page when the API is down', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(json(503, { status: 'degraded', db: 'down', version: '0.0.0' })),
    );
    renderShell();
    expect(await screen.findByRole('alert')).toHaveTextContent(tr.status.unavailable);
    expect(screen.getByRole('heading', { name: tr.app.adminTitle })).toBeInTheDocument();
  });
});

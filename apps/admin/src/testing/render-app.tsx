import { createI18n } from '@ge/i18n';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router';
import { render, type RenderResult } from '@testing-library/react';
import { I18nextProvider } from 'react-i18next';
import { vi } from 'vitest';
import { createAppRouter } from '../app/router.js';
import { AuthProvider } from '../auth/auth-provider.js';

export const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

export const ADMIN = { id: '77777777-7777-4777-8777-777777777777', loginName: 'platform-admin' };
export const session = (accessToken = 'access-1') => ({ accessToken, admin: ADMIN });

type Handler = (body: unknown) => Response;

/** Stubs `fetch` by `METHOD /path` (a query string falls back to the bare path); health answers ok, anything else is a 404. */
export function stubApi(handlers: Record<string, Handler>) {
  const mock = vi.fn<typeof fetch>((input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const key = `${init?.method ?? 'GET'} ${url}`;
    const body = typeof init?.body === 'string' ? (JSON.parse(init.body) as unknown) : undefined;
    const handler = handlers[key] ?? handlers[key.split('?')[0] ?? key];
    if (handler) return Promise.resolve(handler(body));
    if (key === 'GET /api/v1/health')
      return Promise.resolve(json(200, { status: 'ok', db: 'up', version: '0' }));
    return Promise.resolve(json(404, { code: 'not_found' }));
  });
  vi.stubGlobal('fetch', mock);
  return mock;
}

export function bodiesOf(mock: ReturnType<typeof stubApi>, key: string): unknown[] {
  return mock.mock.calls
    .filter(([input, init]) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      return `${init?.method ?? 'GET'} ${url}` === key;
    })
    .map(([, init]) =>
      typeof init?.body === 'string' ? (JSON.parse(init.body) as unknown) : undefined,
    );
}

export function renderApp(url: string): RenderResult {
  const router = createAppRouter(createMemoryHistory({ initialEntries: [url] }));
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <I18nextProvider i18n={createI18n('tr')}>
      <QueryClientProvider client={client}>
        <AuthProvider>
          <RouterProvider router={router} />
        </AuthProvider>
      </QueryClientProvider>
    </I18nextProvider>,
  );
}

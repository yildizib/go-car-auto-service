import { createI18n } from '@ge/i18n';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router';
import { render, type RenderResult } from '@testing-library/react';
import { I18nextProvider } from 'react-i18next';
import { vi } from 'vitest';
import { AuthProvider } from '../auth/auth-provider.js';
import { createAppRouter } from '../app/router.js';

export const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

export const LOC_A = {
  id: '11111111-1111-4111-8111-111111111111',
  name: 'Kadıköy',
  timeZone: 'Europe/Istanbul',
};
export const LOC_B = {
  id: '22222222-2222-4222-8222-222222222222',
  name: 'Ataşehir',
  timeZone: 'Europe/Istanbul',
};
export const TENANT_A = '33333333-3333-4333-8333-333333333333';
export const TENANT_B = '44444444-4444-4444-8444-444444444444';

export function sessionView(overrides: Record<string, unknown> = {}) {
  return {
    user: { id: '55555555-5555-4555-8555-555555555555', loginName: 'ayse' },
    passwordChangeRequired: false,
    memberships: [
      {
        membershipId: '66666666-6666-4666-8666-666666666666',
        tenantId: TENANT_A,
        tenantName: 'Go Electric',
        displayName: 'Ayşe',
      },
    ],
    tenantId: TENANT_A,
    activeLocation: LOC_A,
    locations: [LOC_A],
    permissions: [],
    ...overrides,
  };
}

export const authResponse = (session: unknown, accessToken = 'access-1') => ({
  accessToken,
  session,
});

type Handler = (body: unknown) => Response;

/** Stubs `fetch` by `METHOD /path`; health answers ok, anything else is a 404. */
export function stubApi(handlers: Record<string, Handler>) {
  const mock = vi.fn<typeof fetch>((input, init) => {
    const url = urlOf(input);
    const key = `${init?.method ?? 'GET'} ${url}`;
    const body = typeof init?.body === 'string' ? (JSON.parse(init.body) as unknown) : undefined;
    const handler = handlers[key];
    if (handler) return Promise.resolve(handler(body));
    if (key === 'GET /api/v1/health')
      return Promise.resolve(json(200, { status: 'ok', db: 'up', version: '0' }));
    return Promise.resolve(json(404, { code: 'not_found' }));
  });
  vi.stubGlobal('fetch', mock);
  return mock;
}

function urlOf(input: Parameters<typeof fetch>[0]): string {
  if (typeof input === 'string') return input;
  return input instanceof URL ? input.href : input.url;
}

export function bodyOf(call: Parameters<typeof fetch> | undefined): unknown {
  const body = call?.[1]?.body;
  return typeof body === 'string' ? (JSON.parse(body) as unknown) : undefined;
}

export function calls(mock: ReturnType<typeof stubApi>, key: string) {
  return mock.mock.calls.filter(
    ([input, init]) => `${init?.method ?? 'GET'} ${urlOf(input)}` === key,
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

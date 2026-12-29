import { afterEach, describe, expect, it, vi } from 'vitest';
import { createTokenStore } from '../auth/token-store.js';
import { ApiError, configureAuth, geFetch } from './fetcher.js';

const respond = (status: number, body: unknown) =>
  vi.fn<typeof fetch>(() =>
    Promise.resolve(
      new Response(JSON.stringify(body), {
        status,
        headers: { 'content-type': 'application/json' },
      }),
    ),
  );

describe('geFetch', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('returns the parsed body and sends cookies same-origin', async () => {
    const fetch = respond(200, { ok: true });
    vi.stubGlobal('fetch', fetch);
    await expect(geFetch('/api/v1/health', { method: 'GET' })).resolves.toEqual({ ok: true });
    expect(fetch).toHaveBeenCalledWith(
      '/api/v1/health',
      expect.objectContaining({ credentials: 'include' }),
    );
  });

  it('throws ApiError carrying status and body on non-2xx', async () => {
    vi.stubGlobal('fetch', respond(503, { db: 'down' }));
    const error = await geFetch('/api/v1/health', { method: 'GET' }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 503, body: { db: 'down' } });
  });

  describe('auth', () => {
    const refreshPath = '/api/v1/auth/refresh';
    const json = (status: number, body: unknown) =>
      new Response(JSON.stringify(body), {
        status,
        headers: { 'content-type': 'application/json' },
      });
    const setup = () => {
      const store = createTokenStore();
      const onSessionLost = vi.fn();
      configureAuth({ store, refreshPath, onSessionLost });
      return { store, onSessionLost };
    };

    it('adds bearer header when token set', async () => {
      const { store } = setup();
      store.set('tok');
      const fetch = respond(200, {});
      vi.stubGlobal('fetch', fetch);
      await geFetch('/api/v1/x', { method: 'GET' });
      const init = fetch.mock.calls[0]?.[1] as RequestInit;
      expect(new Headers(init.headers).get('authorization')).toBe('Bearer tok');
    });

    it('two parallel 401s trigger exactly one refresh then both retry', async () => {
      const { store } = setup();
      store.set('old');
      let refreshes = 0;
      const mock = vi.fn<typeof fetch>((url, init) => {
        if (url === refreshPath) {
          refreshes += 1;
          store.get();
          return Promise.resolve(json(200, { accessToken: 'new' }));
        }
        const auth = new Headers(init?.headers).get('authorization');
        return Promise.resolve(auth === 'Bearer new' ? json(200, { ok: url }) : json(401, {}));
      });
      vi.stubGlobal('fetch', mock);
      const [a, b] = await Promise.all([geFetch('/api/v1/a'), geFetch('/api/v1/b')]);
      expect(a).toEqual({ ok: '/api/v1/a' });
      expect(b).toEqual({ ok: '/api/v1/b' });
      expect(refreshes).toBe(1);
      expect(store.get()).toBe('new');
    });

    it('refresh failure calls onSessionLost and rejects with 401', async () => {
      const { store, onSessionLost } = setup();
      store.set('old');
      vi.stubGlobal(
        'fetch',
        vi.fn(() => Promise.resolve(json(401, { code: 'invalid_credentials' }))),
      );
      const error = await geFetch('/api/v1/a').catch((e: unknown) => e);
      expect(error).toBeInstanceOf(ApiError);
      expect(error).toMatchObject({ status: 401 });
      expect(onSessionLost).toHaveBeenCalledTimes(1);
      expect(store.get()).toBeNull();
    });

    it('does not retry the refresh call itself', async () => {
      const { onSessionLost } = setup();
      const fetch = vi.fn(() => Promise.resolve(json(401, {})));
      vi.stubGlobal('fetch', fetch);
      await expect(geFetch(refreshPath, { method: 'POST' })).rejects.toMatchObject({ status: 401 });
      expect(fetch).toHaveBeenCalledTimes(1);
      expect(onSessionLost).not.toHaveBeenCalled();
    });

    it('does not refresh on a failed login', async () => {
      setup();
      const fetch = vi.fn(() => Promise.resolve(json(401, { code: 'invalid_credentials' })));
      vi.stubGlobal('fetch', fetch);
      await expect(geFetch('/api/v1/auth/login', { method: 'POST' })).rejects.toMatchObject({
        status: 401,
      });
      expect(fetch).toHaveBeenCalledTimes(1);
    });
  });
});

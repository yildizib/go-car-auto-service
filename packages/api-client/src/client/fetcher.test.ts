import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError, geFetch } from './fetcher.js';

const respond = (status: number, body: unknown) =>
  vi.fn(() =>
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
});

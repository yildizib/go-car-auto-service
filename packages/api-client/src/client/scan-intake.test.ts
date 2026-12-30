import { afterEach, describe, expect, it, vi } from 'vitest';
import { createTokenStore } from '../auth/token-store.js';
import { ApiError, configureAuth } from './fetcher.js';
import { scanErrorCode, scanIntakePhoto } from './scan-intake.js';

const respond = (status: number, body: unknown) =>
  vi.fn<typeof fetch>(() =>
    Promise.resolve(
      new Response(JSON.stringify(body), {
        status,
        headers: { 'content-type': 'application/json' },
      }),
    ),
  );

describe('scanIntakePhoto', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('posts multipart with file and field to /api/v1/intake/scan', async () => {
    const store = createTokenStore();
    store.set('tok');
    configureAuth({ store, refreshPath: '/api/v1/auth/refresh', onSessionLost: () => undefined });
    const fetch = respond(200, { available: true, candidate: '34ABC123', confidence: 0.9 });
    vi.stubGlobal('fetch', fetch);

    await scanIntakePhoto(new Blob([new Uint8Array([1, 2])], { type: 'image/jpeg' }), 'plate');

    const [url, init] = fetch.mock.calls[0]!;
    expect(url).toBe('/api/v1/intake/scan');
    expect(init?.method).toBe('POST');
    const body = init?.body as FormData;
    expect(body.get('field')).toBe('plate');
    expect(body.get('file')).toBeInstanceOf(Blob);
    const headers = new Headers(init?.headers);
    expect(headers.get('authorization')).toBe('Bearer tok');
    expect(headers.has('content-type')).toBe(false);
  });

  it('returns the parsed response', async () => {
    vi.stubGlobal('fetch', respond(200, { available: false, candidate: null, confidence: null }));
    await expect(scanIntakePhoto(new Blob([new Uint8Array([1])]), 'vin')).resolves.toEqual({
      available: false,
      candidate: null,
      confidence: null,
    });
  });

  it('throws ApiError with the code on 415', async () => {
    vi.stubGlobal('fetch', respond(415, { code: 'unsupported_media_type' }));
    const error = await scanIntakePhoto(new Blob([new Uint8Array([1])]), 'odometer').catch(
      (e: unknown) => e,
    );
    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).status).toBe(415);
    expect(scanErrorCode(error)).toBe('unsupported_media_type');
  });

  it('returns null for errors that are not scan codes', () => {
    expect(scanErrorCode(new ApiError(500, { code: 'boom' }))).toBeNull();
    expect(scanErrorCode(new Error('x'))).toBeNull();
  });
});

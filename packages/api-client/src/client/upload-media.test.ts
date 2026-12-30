import { afterEach, describe, expect, it, vi } from 'vitest';
import { createTokenStore } from '../auth/token-store.js';
import { ApiError, configureAuth } from './fetcher.js';
import { mediaErrorCode, uploadVisitMedia, visitMediaContentUrl } from './upload-media.js';

const VISIT = '11111111-1111-4111-8111-111111111111';
const OP = '22222222-2222-4222-8222-222222222222';
const item = { id: 'x', visitId: VISIT };

const respond = (status: number, body: unknown) =>
  vi.fn<typeof fetch>(() =>
    Promise.resolve(
      new Response(JSON.stringify(body), {
        status,
        headers: { 'content-type': 'application/json' },
      }),
    ),
  );

describe('uploadVisitMedia', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('posts FormData with the file and operation id, with the bearer token and no manual content type', async () => {
    const store = createTokenStore();
    store.set('tok');
    configureAuth({ store, refreshPath: '/api/v1/auth/refresh', onSessionLost: () => undefined });
    const fetch = respond(201, item);
    vi.stubGlobal('fetch', fetch);
    const file = new File([new Uint8Array([1, 2, 3])], 'a.png', { type: 'image/png' });

    await expect(uploadVisitMedia(VISIT, file, OP)).resolves.toEqual(item);

    const [url, init] = fetch.mock.calls[0]!;
    expect(url).toBe(`/api/v1/visits/${VISIT}/media`);
    expect(init?.method).toBe('POST');
    const body = init?.body as FormData;
    expect(body.get('operationId')).toBe(OP);
    expect((body.get('file') as File).name).toBe('a.png');
    const headers = new Headers(init?.headers);
    expect(headers.get('authorization')).toBe('Bearer tok');
    expect(headers.has('content-type')).toBe(false);
  });

  it('leaves operationId out when none is given', async () => {
    const fetch = respond(201, item);
    vi.stubGlobal('fetch', fetch);
    await uploadVisitMedia(VISIT, new File([new Uint8Array([1])], 'a.png'));
    expect((fetch.mock.calls[0]![1]?.body as FormData).has('operationId')).toBe(false);
  });

  it.each([
    [413, 'file_too_large'],
    [415, 'unsupported_media_type'],
    [409, 'media_limit_reached'],
    [422, 'operation_invalid'],
  ])('keeps status %i and its code %s on the thrown error', async (status, code) => {
    vi.stubGlobal('fetch', respond(status, { code }));
    const error = await uploadVisitMedia(VISIT, new File([new Uint8Array([1])], 'a.png')).catch(
      (e: unknown) => e,
    );
    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).status).toBe(status);
    expect(mediaErrorCode(error)).toBe(code);
  });

  it('returns null for errors that are not media codes', () => {
    expect(mediaErrorCode(new ApiError(500, { code: 'boom' }))).toBeNull();
    expect(mediaErrorCode(new Error('x'))).toBeNull();
  });

  it('builds the authenticated content path', () => {
    expect(visitMediaContentUrl('abc')).toBe('/api/v1/media/abc/content');
  });
});

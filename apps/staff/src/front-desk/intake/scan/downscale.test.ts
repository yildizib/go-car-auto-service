import { afterEach, describe, expect, it, vi } from 'vitest';
import { downscaleToJpeg, fitWithin } from './downscale.js';

describe('fitWithin', () => {
  it('keeps a small image as it is', () => {
    expect(fitWithin(800, 600, 1600)).toEqual({ width: 800, height: 600 });
  });
  it('scales the long edge down to the limit and keeps the ratio', () => {
    expect(fitWithin(4000, 3000, 1600)).toEqual({ width: 1600, height: 1200 });
    expect(fitWithin(3000, 4000, 1600)).toEqual({ width: 1200, height: 1600 });
  });
});

describe('downscaleToJpeg', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('draws at most 1600 px on the long edge and returns a JPEG blob', async () => {
    vi.stubGlobal(
      'createImageBitmap',
      vi.fn(() => Promise.resolve({ width: 4000, height: 3000, close: vi.fn() })),
    );
    const drawn: number[] = [];
    const canvas = {
      width: 0,
      height: 0,
      getContext: () => ({ drawImage: () => drawn.push(canvas.width, canvas.height) }),
      toBlob: (done: (b: Blob | null) => void, type: string) =>
        done(new Blob([new Uint8Array([1])], { type })),
    };
    vi.spyOn(document, 'createElement').mockReturnValue(canvas as unknown as HTMLElement);
    const out = await downscaleToJpeg(new File([new Uint8Array([1])], 'a.png'));
    expect(out.type).toBe('image/jpeg');
    expect(Math.max(canvas.width, canvas.height)).toBeLessThanOrEqual(1600);
    expect(drawn).toEqual([1600, 1200]);
    vi.restoreAllMocks();
  });
});

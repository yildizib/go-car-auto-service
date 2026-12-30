import { describe, expect, it } from 'vitest';
import { sniffImageType } from './sniff.js';

const ftyp = (brand: string) =>
  Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from(`ftyp${brand}`), Buffer.alloc(12)]);

describe('sniffImageType', () => {
  it('detects the five allowed image types by signature', () => {
    expect(sniffImageType(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0]))).toBe('image/jpeg');
    expect(
      sniffImageType(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0])),
    ).toBe('image/png');
    expect(
      sniffImageType(
        Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBPVP8 ')]),
      ),
    ).toBe('image/webp');
    expect(sniffImageType(ftyp('heic'))).toBe('image/heic');
    expect(sniffImageType(ftyp('mif1'))).toBe('image/heif');
    expect(sniffImageType(ftyp('heif'))).toBe('image/heif');
  });

  it('returns null for text, executables, empty and unknown ftyp brands', () => {
    expect(sniffImageType(Buffer.from('<?php echo 1;'))).toBeNull();
    expect(sniffImageType(Buffer.from('MZ\x90\x00\x03\x00\x00\x00'))).toBeNull();
    expect(sniffImageType(Buffer.alloc(0))).toBeNull();
    expect(sniffImageType(ftyp('mp42'))).toBeNull();
    expect(
      sniffImageType(
        Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WAVEfmt ')]),
      ),
    ).toBeNull();
  });
});

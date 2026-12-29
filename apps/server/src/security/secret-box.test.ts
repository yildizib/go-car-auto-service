import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { openSecret, sealSecret } from './secret-box.js';

const KEY = randomBytes(32).toString('hex');

describe('secret box', () => {
  it('round-trips a secret', () => {
    const plain = randomBytes(20);
    expect(openSecret(sealSecret(plain, KEY), KEY).equals(plain)).toBe(true);
  });

  it('uses a fresh IV per seal', () => {
    const plain = randomBytes(20);
    expect(sealSecret(plain, KEY).equals(sealSecret(plain, KEY))).toBe(false);
  });

  it('rejects a tampered byte and a wrong key', () => {
    const sealed = sealSecret(randomBytes(20), KEY);
    const last = sealed.length - 1;
    sealed.writeUInt8(sealed.readUInt8(last) ^ 1, last);
    expect(() => openSecret(sealed, KEY)).toThrow();
    expect(() =>
      openSecret(sealSecret(randomBytes(20), KEY), randomBytes(32).toString('hex')),
    ).toThrow();
  });
});

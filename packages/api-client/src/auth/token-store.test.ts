import { afterEach, describe, expect, it, vi } from 'vitest';
import { createTokenStore } from './token-store.js';

describe('createTokenStore', () => {
  afterEach(() => vi.restoreAllMocks());

  it('holds the token in memory and notifies subscribers', () => {
    const store = createTokenStore();
    const seen: (string | null)[] = [];
    const off = store.subscribe(() => seen.push(store.get()));
    store.set('a');
    store.set(null);
    off();
    store.set('b');
    expect(seen).toEqual(['a', null]);
    expect(store.get()).toBe('b');
  });

  it('never touches localStorage', () => {
    const setItem = vi.spyOn(Storage.prototype, 'setItem');
    createTokenStore().set('secret');
    expect(setItem).not.toHaveBeenCalled();
  });
});

export interface TokenStore {
  get(): string | null;
  set(token: string | null): void;
  subscribe(listener: () => void): () => void;
}

/** Access token holder. Memory only: the token never reaches web storage. */
export function createTokenStore(): TokenStore {
  let token: string | null = null;
  const listeners = new Set<() => void>();
  return {
    get: () => token,
    set(next) {
      token = next;
      for (const listener of listeners) listener();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

import type { TokenStore } from '../auth/token-store.js';

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly body: unknown,
  ) {
    super(`API request failed with status ${status}`);
    this.name = 'ApiError';
  }
}

async function readBody(res: Response): Promise<unknown> {
  const text = await res.text();
  if (!text) return undefined;
  const type = res.headers.get('content-type') ?? '';
  return type.includes('json') ? (JSON.parse(text) as unknown) : text;
}

export interface AuthConfig {
  store: TokenStore;
  refreshPath: '/api/v1/auth/refresh' | '/api/v1/platform/auth/refresh';
  onSessionLost: () => void;
}

const NO_RETRY_PATHS = [
  '/api/v1/auth/login',
  '/api/v1/platform/auth/login',
  '/api/v1/platform/auth/totp',
];

let auth: AuthConfig | undefined;
let refreshing: Promise<boolean> | undefined;

export function configureAuth(config: AuthConfig): void {
  auth = config;
  refreshing = undefined;
}

function pathOf(url: string): string {
  return url.split('?')[0] ?? url;
}

async function send(url: string, init: RequestInit): Promise<Response> {
  const headers = new Headers(init.headers);
  const token = auth?.store.get();
  if (token) headers.set('authorization', `Bearer ${token}`);
  return fetch(url, { ...init, headers, credentials: 'include' });
}

/** One refresh at a time: parallel 401s share the same promise. */
function refresh(config: AuthConfig): Promise<boolean> {
  refreshing ??= (async () => {
    try {
      const res = await fetch(config.refreshPath, { method: 'POST', credentials: 'include' });
      if (!res.ok) return false;
      const body = (await readBody(res)) as { accessToken?: string } | undefined;
      if (!body?.accessToken) return false;
      config.store.set(body.accessToken);
      return true;
    } catch {
      return false;
    }
  })().finally(() => {
    refreshing = undefined;
  });
  return refreshing;
}

async function request(
  url: string,
  init: RequestInit,
  read: (res: Response) => Promise<unknown>,
): Promise<unknown> {
  let res = await send(url, init);
  const config = auth;
  const path = pathOf(url);
  const refreshable =
    config !== undefined &&
    res.status === 401 &&
    path !== config.refreshPath &&
    !NO_RETRY_PATHS.includes(path);
  if (refreshable) {
    if (await refresh(config)) {
      res = await send(url, init);
    } else {
      config.store.set(null);
      config.onSessionLost();
    }
  }
  if (!res.ok) throw new ApiError(res.status, await readBody(res));
  return read(res);
}

/** Fetcher used by every generated call: same-origin, cookies, bearer token, one refresh retry. */
export async function geFetch<T>(url: string, init: RequestInit = {}): Promise<T> {
  return (await request(url, init, readBody)) as T;
}

/** Same as `geFetch`, for binary responses such as stored photos. */
export function geFetchBlob(url: string, init: RequestInit = {}): Promise<Blob> {
  return request(url, init, (res) => res.blob()) as Promise<Blob>;
}

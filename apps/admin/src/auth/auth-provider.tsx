import {
  configureAuth,
  createTokenStore,
  platformLogout,
  platformRefresh,
  type PlatformAdminView,
  type PlatformSessionResponse,
} from '@ge/api-client';
import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { AdminSessionContext } from './session-context.js';

/** Restores the platform session from its refresh cookie once, then exposes it to the app. */
export function AuthProvider({ children }: { children: ReactNode }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [store] = useState(createTokenStore);
  const [admin, setAdmin] = useState<PlatformAdminView | null>(null);
  const [ready, setReady] = useState(false);
  // One refresh per page load: a second call would replay a rotated token and revoke the family.
  const boot = useRef<Promise<PlatformSessionResponse | null>>(undefined);

  useEffect(() => {
    configureAuth({
      store,
      refreshPath: '/api/v1/platform/auth/refresh',
      onSessionLost: () => {
        setAdmin(null);
        queryClient.clear();
      },
    });
    let live = true;
    boot.current ??= platformRefresh().catch(() => null);
    void boot.current.then((response) => {
      if (!live) return;
      if (response) {
        store.set(response.accessToken);
        setAdmin(response.admin);
      }
      setReady(true);
    });
    return () => {
      live = false;
    };
  }, [store, queryClient]);

  const setFromResponse = useCallback(
    (response: PlatformSessionResponse) => {
      store.set(response.accessToken);
      setAdmin(response.admin);
    },
    [store],
  );

  const logout = useCallback(async () => {
    try {
      await platformLogout();
    } catch {
      // The session is dropped locally either way.
    }
    store.set(null);
    setAdmin(null);
    queryClient.clear();
  }, [store, queryClient]);

  const value = useMemo(
    () => ({ admin, setFromResponse, logout }),
    [admin, setFromResponse, logout],
  );

  if (!ready) {
    return (
      <div role="status" className="grid min-h-dvh place-items-center bg-bg text-muted">
        {t('auth.loading')}
      </div>
    );
  }
  return <AdminSessionContext.Provider value={value}>{children}</AdminSessionContext.Provider>;
}

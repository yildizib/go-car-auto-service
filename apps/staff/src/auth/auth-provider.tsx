import {
  configureAuth,
  createTokenStore,
  logout as logoutRequest,
  refreshSession,
  type AuthResponse,
  type SessionView,
} from '@ge/api-client';
import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { SessionContext } from './session-context.js';

/** Restores the session from the refresh cookie once, then exposes it to the app. */
export function AuthProvider({ children }: { children: ReactNode }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [store] = useState(createTokenStore);
  const [session, setSession] = useState<SessionView | null>(null);
  const [ready, setReady] = useState(false);
  // One refresh per page load: a second call would replay a rotated token and revoke the family.
  const boot = useRef<Promise<AuthResponse | null>>(undefined);

  useEffect(() => {
    configureAuth({
      store,
      refreshPath: '/api/v1/auth/refresh',
      onSessionLost: () => {
        setSession(null);
        queryClient.clear();
      },
    });
    let live = true;
    boot.current ??= refreshSession().catch(() => null);
    void boot.current.then((response) => {
      if (!live) return;
      if (response) {
        store.set(response.accessToken);
        setSession(response.session);
      }
      setReady(true);
    });
    return () => {
      live = false;
    };
  }, [store, queryClient]);

  const setFromAuthResponse = useCallback(
    (response: AuthResponse) => {
      store.set(response.accessToken);
      setSession(response.session);
    },
    [store],
  );

  const logout = useCallback(async () => {
    try {
      await logoutRequest();
    } catch {
      // The session is dropped locally either way.
    }
    store.set(null);
    setSession(null);
    queryClient.clear();
  }, [store, queryClient]);

  const value = useMemo(
    () => ({ session, setFromAuthResponse, logout }),
    [session, setFromAuthResponse, logout],
  );

  if (!ready) {
    return (
      <div role="status" className="grid min-h-dvh place-items-center bg-bg text-muted">
        {t('auth.loading')}
      </div>
    );
  }
  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

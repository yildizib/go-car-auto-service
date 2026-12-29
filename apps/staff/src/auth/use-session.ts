import type { SessionView } from '@ge/api-client';
import { useContext } from 'react';
import { SessionContext, type SessionApi } from './session-context.js';

export type Landing = '/login' | '/change-password' | '/select-tenant' | '/select-location';

/** The step a session must complete before it can reach the app; `null` means it is ready. */
export function landingFor(session: SessionView | null): Landing | null {
  if (!session) return '/login';
  if (session.passwordChangeRequired) return '/change-password';
  if (!session.tenantId) return '/select-tenant';
  if (!session.activeLocation && session.locations.length > 1) return '/select-location';
  return null;
}

export function useSession(): SessionApi {
  return useContext(SessionContext);
}

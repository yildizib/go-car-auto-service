import type { AuthResponse, SessionView } from '@ge/api-client';
import { createContext } from 'react';

export interface SessionApi {
  session: SessionView | null;
  setFromAuthResponse: (response: AuthResponse) => void;
  logout: () => Promise<void>;
}

export const SessionContext = createContext<SessionApi>({
  session: null,
  setFromAuthResponse: () => undefined,
  logout: () => Promise.resolve(),
});

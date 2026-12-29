import type { PlatformAdminView, PlatformSessionResponse } from '@ge/api-client';
import { createContext } from 'react';

export interface AdminSessionApi {
  admin: PlatformAdminView | null;
  setFromResponse: (response: PlatformSessionResponse) => void;
  logout: () => Promise<void>;
}

export const AdminSessionContext = createContext<AdminSessionApi>({
  admin: null,
  setFromResponse: () => undefined,
  logout: () => Promise.resolve(),
});

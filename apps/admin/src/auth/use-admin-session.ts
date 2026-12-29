import { useContext } from 'react';
import { AdminSessionContext, type AdminSessionApi } from './session-context.js';

export function useAdminSession(): AdminSessionApi {
  return useContext(AdminSessionContext);
}

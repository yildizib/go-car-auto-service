import { createRoute, Navigate, Outlet } from '@tanstack/react-router';
import { useAdminSession } from '../auth/use-admin-session.js';
import { rootRoute } from './root.js';

function AuthedLayout() {
  const { admin } = useAdminSession();
  if (!admin) return <Navigate to="/login" replace />;
  return <Outlet />;
}

/** Pathless layout: only a signed-in platform admin passes. */
export const authedRoute = createRoute({
  getParentRoute: () => rootRoute,
  id: 'authed',
  component: AuthedLayout,
});

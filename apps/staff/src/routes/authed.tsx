import { createRoute, Navigate, Outlet } from '@tanstack/react-router';
import { landingFor, useSession } from '../auth/use-session.js';
import { rootRoute } from './root.js';

function AuthedLayout() {
  const { session } = useSession();
  const target = landingFor(session);
  if (target) return <Navigate to={target} replace />;
  return <Outlet />;
}

/** Pathless layout: only a fully set-up session (password, tenant, location) passes. */
export const authedRoute = createRoute({
  getParentRoute: () => rootRoute,
  id: 'authed',
  component: AuthedLayout,
});

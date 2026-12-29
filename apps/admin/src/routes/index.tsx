import { createRoute, Navigate } from '@tanstack/react-router';
import { authedRoute } from './authed.js';

export const indexRoute = createRoute({
  getParentRoute: () => authedRoute,
  path: '/',
  component: () => <Navigate to="/tenants" replace />,
});

import { createRoute } from '@tanstack/react-router';
import { VisitsPage } from '../front-desk/visits/visits-page.js';
import { authedRoute } from './authed.js';

export const visitsRoute = createRoute({
  getParentRoute: () => authedRoute,
  path: '/visits',
  component: VisitsPage,
});

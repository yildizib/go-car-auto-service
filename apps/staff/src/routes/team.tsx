import { createRoute } from '@tanstack/react-router';
import { TeamPage } from '../team/team-page.js';
import { authedRoute } from './authed.js';

export const teamRoute = createRoute({
  getParentRoute: () => authedRoute,
  path: '/team',
  component: TeamPage,
});

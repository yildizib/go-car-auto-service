import { createRoute } from '@tanstack/react-router';
import { AppointmentsPage } from '../front-desk/appointments/appointments-page.js';
import { authedRoute } from './authed.js';

export const appointmentsRoute = createRoute({
  getParentRoute: () => authedRoute,
  path: '/appointments',
  component: AppointmentsPage,
});

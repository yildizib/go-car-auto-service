import { createRoute } from '@tanstack/react-router';
import { CustomersPage } from '../front-desk/customers/customers-page.js';
import { authedRoute } from './authed.js';

export const customersRoute = createRoute({
  getParentRoute: () => authedRoute,
  path: '/customers',
  component: CustomersPage,
});

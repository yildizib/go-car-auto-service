import { createRoute } from '@tanstack/react-router';
import { CustomerDetail } from '../front-desk/customers/customer-detail.js';
import { authedRoute } from './authed.js';

function CustomerDetailRoute() {
  const { customerId } = customerDetailRoute.useParams();
  return <CustomerDetail customerId={customerId} />;
}

export const customerDetailRoute = createRoute({
  getParentRoute: () => authedRoute,
  path: '/customers/$customerId',
  component: CustomerDetailRoute,
});

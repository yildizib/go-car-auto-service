import { createRouter, type RouterHistory } from '@tanstack/react-router';
import { authedRoute } from '../routes/authed.js';
import { indexRoute } from '../routes/index.js';
import { loginRoute } from '../routes/login.js';
import { provisionRoute } from '../routes/provision.js';
import { rootRoute } from '../routes/root.js';
import { tenantsRoute } from '../routes/tenants.js';

const routeTree = rootRoute.addChildren([
  loginRoute,
  authedRoute.addChildren([indexRoute, tenantsRoute, provisionRoute]),
]);

export function createAppRouter(history?: RouterHistory) {
  return createRouter({ routeTree, basepath: '/admin', ...(history ? { history } : {}) });
}

declare module '@tanstack/react-router' {
  interface Register {
    router: ReturnType<typeof createAppRouter>;
  }
}

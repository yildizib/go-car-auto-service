import { createRouter, type RouterHistory } from '@tanstack/react-router';
import { authedRoute } from '../routes/authed.js';
import { changePasswordRoute } from '../routes/change-password.js';
import { indexRoute } from '../routes/index.js';
import { loginRoute } from '../routes/login.js';
import { rootRoute } from '../routes/root.js';
import { selectLocationRoute } from '../routes/select-location.js';
import { selectTenantRoute } from '../routes/select-tenant.js';
import { teamRoute } from '../routes/team.js';

const routeTree = rootRoute.addChildren([
  loginRoute,
  changePasswordRoute,
  selectTenantRoute,
  selectLocationRoute,
  authedRoute.addChildren([indexRoute, teamRoute]),
]);

export function createAppRouter(history?: RouterHistory) {
  return createRouter({ routeTree, basepath: '/', ...(history ? { history } : {}) });
}

declare module '@tanstack/react-router' {
  interface Register {
    router: ReturnType<typeof createAppRouter>;
  }
}

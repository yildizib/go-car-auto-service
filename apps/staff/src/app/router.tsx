import { createRouter, type RouterHistory } from '@tanstack/react-router';
import { appointmentsRoute } from '../routes/appointments.js';
import { authedRoute } from '../routes/authed.js';
import { changePasswordRoute } from '../routes/change-password.js';
import { customerDetailRoute } from '../routes/customer-detail.js';
import { customersRoute } from '../routes/customers.js';
import { indexRoute } from '../routes/index.js';
import { intakeRoute } from '../routes/intake.js';
import { loginRoute } from '../routes/login.js';
import { rootRoute } from '../routes/root.js';
import { selectLocationRoute } from '../routes/select-location.js';
import { selectTenantRoute } from '../routes/select-tenant.js';
import { auditRoute } from '../routes/audit.js';
import { teamRoute } from '../routes/team.js';
import { visitsRoute } from '../routes/visits.js';
import { visitDetailRoute } from '../routes/visit-detail.js';

const routeTree = rootRoute.addChildren([
  loginRoute,
  changePasswordRoute,
  selectTenantRoute,
  selectLocationRoute,
  authedRoute.addChildren([
    indexRoute,
    teamRoute,
    auditRoute,
    customersRoute,
    customerDetailRoute,
    appointmentsRoute,
    intakeRoute,
    visitsRoute,
    visitDetailRoute,
  ]),
]);

export function createAppRouter(history?: RouterHistory) {
  return createRouter({ routeTree, basepath: '/', ...(history ? { history } : {}) });
}

declare module '@tanstack/react-router' {
  interface Register {
    router: ReturnType<typeof createAppRouter>;
  }
}

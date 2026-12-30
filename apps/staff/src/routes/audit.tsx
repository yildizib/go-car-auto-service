import { createRoute } from '@tanstack/react-router';
import { AuditPage } from '../audit/audit-page.js';
import { authedRoute } from './authed.js';

export const auditRoute = createRoute({
  getParentRoute: () => authedRoute,
  path: '/audit',
  component: AuditPage,
});

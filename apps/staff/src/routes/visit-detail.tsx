import { createRoute } from '@tanstack/react-router';
import { VisitDetail } from '../front-desk/visits/visit-detail.js';
import { authedRoute } from './authed.js';

function VisitDetailRoute() {
  const { visitId } = visitDetailRoute.useParams();
  return <VisitDetail visitId={visitId} />;
}

export const visitDetailRoute = createRoute({
  getParentRoute: () => authedRoute,
  path: '/visits/$visitId',
  component: VisitDetailRoute,
});

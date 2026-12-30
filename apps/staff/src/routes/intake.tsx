import { createRoute } from '@tanstack/react-router';
import { IntakeWizard } from '../front-desk/intake/intake-wizard.js';
import { authedRoute } from './authed.js';

type IntakeSearch = { appointmentId?: string; customerId?: string; vehicleId?: string };

const text = (value: unknown) => (typeof value === 'string' && value ? value : undefined);

function IntakeRoute() {
  const { appointmentId, customerId, vehicleId } = intakeRoute.useSearch();
  return (
    <IntakeWizard appointmentId={appointmentId} customerId={customerId} vehicleId={vehicleId} />
  );
}

export const intakeRoute = createRoute({
  getParentRoute: () => authedRoute,
  path: '/intake',
  validateSearch: (search: Record<string, unknown>): IntakeSearch => {
    const appointmentId = text(search.appointmentId);
    const customerId = text(search.customerId);
    const vehicleId = text(search.vehicleId);
    return {
      ...(appointmentId ? { appointmentId } : {}),
      ...(customerId ? { customerId } : {}),
      ...(vehicleId ? { vehicleId } : {}),
    };
  },
  component: IntakeRoute,
});

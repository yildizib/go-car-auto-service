import { ForbiddenException, Injectable } from '@nestjs/common';
import { and, asc, count, desc, eq } from 'drizzle-orm';
import { HOME_LIST_CAP, type HomeSummary } from '@ge/contracts';
import type { Actor } from '../../auth/staff/current-actor.js';
import { appointment, customer, serviceVisit, vehicle } from '../../db/schema/index.js';
import type { Tx } from '../../db/tx/tx-runner.js';
import { AppointmentsService } from '../appointments/appointments.service.js';

@Injectable()
export class HomeSummaryService {
  constructor(private readonly appointments: AppointmentsService) {}

  /** Builds only the sections whose guarding permission key the actor holds. */
  async summary(tx: Tx, actor: Actor): Promise<HomeSummary> {
    const locationId = actor.activeLocationId;
    if (!locationId) throw new ForbiddenException({ code: 'no_active_location' });
    const tenant = actor.tenantId;
    const out: HomeSummary = {};

    if (actor.permissions.has('visit.read')) {
      const open = and(eq(serviceVisit.tenantId, tenant), eq(serviceVisit.status, 'open'));
      const here = and(open, eq(serviceVisit.locationId, locationId));
      const [hereCount] = await tx.select({ n: count() }).from(serviceVisit).where(here);
      const items = await tx
        .select()
        .from(serviceVisit)
        .where(here)
        .orderBy(desc(serviceVisit.openedAt), desc(serviceVisit.id))
        .limit(HOME_LIST_CAP);
      out.openVisitsHere = {
        count: hereCount?.n ?? 0,
        items: items.map((r) => ({
          id: r.id,
          locationId: r.locationId,
          customerName: r.customerNameSnapshot,
          plate: r.plateSnapshot,
          odometerKm: r.odometerKm,
          openedAt: r.openedAt.toISOString(),
        })),
      };
      const [tenantCount] = await tx.select({ n: count() }).from(serviceVisit).where(open);
      out.openVisitsTenant = { count: tenantCount?.n ?? 0 };
    }

    if (actor.permissions.has('appointment.read')) {
      const scheduled = and(
        eq(appointment.tenantId, tenant),
        eq(appointment.locationId, locationId),
        eq(appointment.status, 'scheduled'),
      );
      const [total] = await tx.select({ n: count() }).from(appointment).where(scheduled);
      const rows = await tx
        .select()
        .from(appointment)
        .where(scheduled)
        .orderBy(asc(appointment.scheduledAt), asc(appointment.id))
        .limit(HOME_LIST_CAP);
      out.scheduledAppointments = {
        count: total?.n ?? 0,
        items: await this.appointments.toViews(tx, actor, rows),
      };
    }

    const canVehicles = actor.permissions.has('vehicle.read');
    const canCustomers = actor.permissions.has('customer.read');
    if (canVehicles || canCustomers) {
      out.registry = {};
      if (canVehicles) {
        const [v] = await tx
          .select({ n: count() })
          .from(vehicle)
          .where(eq(vehicle.tenantId, tenant));
        out.registry.vehicles = v?.n ?? 0;
      }
      if (canCustomers) {
        const [c] = await tx
          .select({ n: count() })
          .from(customer)
          .where(eq(customer.tenantId, tenant));
        out.registry.customers = c?.n ?? 0;
      }
    }
    return out;
  }
}

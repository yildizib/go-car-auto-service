import { Injectable } from '@nestjs/common';
import { and, desc, eq, inArray, or, type SQL } from 'drizzle-orm';
import type { HistoryView } from '@ge/contracts';
import type { Actor } from '../../auth/staff/current-actor.js';
import {
  appointment,
  customer,
  recordHistory,
  serviceVisit,
  vehicle,
  vehicleCustomer,
} from '../../db/schema/index.js';
import type { Tx } from '../../db/tx/tx-runner.js';
import { notFound } from '../common.js';
import { AppointmentsService } from '../appointments/appointments.service.js';
import { toVisitView } from '../visits/visits.service.js';
import { HistoryReader } from './history.reader.js';

@Injectable()
export class HistoryService {
  constructor(
    private readonly reader: HistoryReader,
    private readonly appointments: AppointmentsService,
  ) {}

  /** Visits, appointments and timeline for one subject; reads span every tenant location. */
  private async assemble(
    tx: Tx,
    actor: Actor,
    subject: { type: 'customer' | 'vehicle'; id: string },
    byVisit: SQL,
    byAppointment: SQL,
  ): Promise<HistoryView> {
    const visits = await tx
      .select()
      .from(serviceVisit)
      .where(and(eq(serviceVisit.tenantId, actor.tenantId), byVisit))
      .orderBy(desc(serviceVisit.openedAt), desc(serviceVisit.id));
    const appointmentRows = await tx
      .select()
      .from(appointment)
      .where(and(eq(appointment.tenantId, actor.tenantId), byAppointment))
      .orderBy(desc(appointment.scheduledAt), desc(appointment.id));
    const visitIds = visits.map((v) => v.id);
    const appointmentIds = appointmentRows.map((a) => a.id);
    const timeline = await this.reader.timeline(
      tx,
      actor,
      or(
        and(eq(recordHistory.subjectType, subject.type), eq(recordHistory.subjectId, subject.id)),
        visitIds.length > 0 ? inArray(recordHistory.visitId, visitIds) : undefined,
        appointmentIds.length > 0
          ? and(
              eq(recordHistory.subjectType, 'appointment'),
              inArray(recordHistory.subjectId, appointmentIds),
            )
          : undefined,
      ),
    );
    return {
      visits: visits.map(toVisitView),
      appointments: await this.appointments.toViews(tx, actor, appointmentRows),
      timeline,
    };
  }

  async customer(tx: Tx, actor: Actor, id: string): Promise<HistoryView> {
    const [c] = await tx
      .select({ id: customer.id })
      .from(customer)
      .where(and(eq(customer.id, id), eq(customer.tenantId, actor.tenantId)));
    if (!c) throw notFound();
    return this.assemble(
      tx,
      actor,
      { type: 'customer', id },
      eq(serviceVisit.customerId, id),
      eq(appointment.customerId, id),
    );
  }

  async vehicle(tx: Tx, actor: Actor, id: string): Promise<HistoryView> {
    const [v] = await tx
      .select({ id: vehicle.id })
      .from(vehicle)
      .where(and(eq(vehicle.id, id), eq(vehicle.tenantId, actor.tenantId)));
    if (!v) throw notFound();
    const view = await this.assemble(
      tx,
      actor,
      { type: 'vehicle', id },
      eq(serviceVisit.vehicleId, id),
      eq(appointment.vehicleId, id),
    );
    const owners = await tx
      .select({
        id: customer.id,
        label: customer.displayName,
        validFrom: vehicleCustomer.validFrom,
        validTo: vehicleCustomer.validTo,
      })
      .from(vehicleCustomer)
      .innerJoin(customer, eq(customer.id, vehicleCustomer.customerId))
      .where(and(eq(vehicleCustomer.tenantId, actor.tenantId), eq(vehicleCustomer.vehicleId, id)))
      .orderBy(desc(vehicleCustomer.validFrom), desc(vehicleCustomer.id));
    return {
      ...view,
      associations: owners.map((o) => ({
        customer: { id: o.id, label: o.label },
        validFrom: o.validFrom.toISOString(),
        validTo: o.validTo?.toISOString() ?? null,
      })),
    };
  }
}

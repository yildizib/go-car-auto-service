import { ForbiddenException, Injectable } from '@nestjs/common';
import { and, desc, eq, gte, isNull, lt } from 'drizzle-orm';
import type { ListVisitsQuery, OpenVisitRequest, VisitDetailView, VisitView } from '@ge/contracts';
import type { Actor } from '../../auth/staff/current-actor.js';
import { maskNationalId } from '../../common/normalize.js';
import {
  appointment,
  customer,
  recordHistory,
  serviceVisit,
  tenantMembership,
  vehicle,
  vehicleCustomer,
  visitHandover,
} from '../../db/schema/index.js';
import type { Tx } from '../../db/tx/tx-runner.js';
import { conflict, notFound } from '../common.js';
import { HistoryReader } from '../history/history.reader.js';
import { HistoryWriter } from '../history/history.writer.js';

type Row = typeof serviceVisit.$inferSelect;

export const toVisitView = (r: Row): VisitView => ({
  id: r.id,
  locationId: r.locationId,
  customerId: r.customerId,
  vehicleId: r.vehicleId,
  appointmentId: r.appointmentId,
  status: r.status,
  customerName: r.customerNameSnapshot,
  plate: r.plateSnapshot,
  odometerKm: r.odometerKm,
  odometerUnavailableReason: r.odometerUnavailableReason,
  openedAt: r.openedAt.toISOString(),
  version: r.version,
});

@Injectable()
export class VisitsService {
  constructor(
    private readonly history: HistoryWriter,
    private readonly reader: HistoryReader,
  ) {}

  async list(tx: Tx, actor: Actor, q: ListVisitsQuery): Promise<VisitView[]> {
    const rows = await tx
      .select()
      .from(serviceVisit)
      .where(
        and(
          eq(serviceVisit.tenantId, actor.tenantId),
          q.locationId ? eq(serviceVisit.locationId, q.locationId) : undefined,
          q.status ? eq(serviceVisit.status, q.status) : undefined,
          gte(serviceVisit.openedAt, new Date(q.from)),
          lt(serviceVisit.openedAt, new Date(q.to)),
        ),
      )
      .orderBy(desc(serviceVisit.openedAt), desc(serviceVisit.id));
    return rows.map(toVisitView);
  }

  async get(tx: Tx, actor: Actor, id: string): Promise<VisitDetailView> {
    const [row] = await tx
      .select()
      .from(serviceVisit)
      .where(and(eq(serviceVisit.id, id), eq(serviceVisit.tenantId, actor.tenantId)));
    if (!row) throw notFound();
    const handovers = await tx
      .select({
        kind: visitHandover.kind,
        name: visitHandover.name,
        phone: visitHandover.phone,
        nationalId: visitHandover.nationalId,
        staffName: tenantMembership.displayName,
        occurredAt: visitHandover.occurredAt,
      })
      .from(visitHandover)
      .innerJoin(tenantMembership, eq(tenantMembership.id, visitHandover.staffMembershipId))
      .where(and(eq(visitHandover.visitId, id), eq(visitHandover.tenantId, actor.tenantId)))
      .orderBy(visitHandover.occurredAt);
    return {
      visit: toVisitView(row),
      handovers: handovers.map((h) => ({
        kind: h.kind,
        name: h.name,
        phone: h.phone,
        nationalIdMasked: maskNationalId(h.nationalId),
        staffName: h.staffName,
        occurredAt: h.occurredAt.toISOString(),
      })),
      timeline: await this.reader.timeline(tx, actor, eq(recordHistory.visitId, id)),
    };
  }

  async open(tx: Tx, actor: Actor, body: OpenVisitRequest): Promise<VisitDetailView> {
    const locationId = actor.activeLocationId as string;

    const [cust] = await tx
      .select()
      .from(customer)
      .where(and(eq(customer.id, body.customerId), eq(customer.tenantId, actor.tenantId)));
    if (!cust) throw notFound();
    const [veh] = await tx
      .select()
      .from(vehicle)
      .where(and(eq(vehicle.id, body.vehicleId), eq(vehicle.tenantId, actor.tenantId)));
    if (!veh) throw notFound();
    if (cust.status !== 'active') throw conflict('customer_inactive');
    if (veh.status !== 'active') throw conflict('vehicle_inactive');

    const [owner] = await tx
      .select({ customerId: vehicleCustomer.customerId })
      .from(vehicleCustomer)
      .where(
        and(
          eq(vehicleCustomer.tenantId, actor.tenantId),
          eq(vehicleCustomer.vehicleId, veh.id),
          isNull(vehicleCustomer.validTo),
        ),
      );
    if (owner?.customerId !== cust.id) throw conflict('customer_not_current');

    if (body.appointmentId) {
      const [appt] = await tx
        .select()
        .from(appointment)
        .where(
          and(eq(appointment.id, body.appointmentId), eq(appointment.tenantId, actor.tenantId)),
        );
      if (!appt) throw notFound();
      if (appt.locationId !== locationId) throw new ForbiddenException({ code: 'wrong_location' });
      if (appt.status === 'converted') throw conflict('appointment_already_converted');
      if (appt.status !== 'scheduled') throw conflict('appointment_not_scheduled');
      // The conditional update serialises concurrent conversions: the loser re-checks after the winner commits.
      const converted = await tx
        .update(appointment)
        .set({ status: 'converted', updatedAt: new Date() })
        .where(and(eq(appointment.id, appt.id), eq(appointment.status, 'scheduled')))
        .returning({ id: appointment.id });
      if (converted.length === 0) throw conflict('appointment_already_converted');
    }

    const [created] = await tx
      .insert(serviceVisit)
      .values({
        tenantId: actor.tenantId,
        locationId,
        customerId: cust.id,
        vehicleId: veh.id,
        appointmentId: body.appointmentId ?? null,
        customerNameSnapshot: cust.displayName,
        plateSnapshot: veh.plate,
        odometerKm: body.odometerKm ?? null,
        odometerUnavailableReason: body.odometerUnavailableReason ?? null,
      })
      .returning();
    const visit = created as Row;

    await tx.insert(visitHandover).values({
      tenantId: actor.tenantId,
      visitId: visit.id,
      kind: 'dropoff',
      name: body.dropoff.name,
      phone: body.dropoff.phone,
      nationalId: body.dropoff.nationalId ?? null,
      staffMembershipId: actor.membershipId,
    });

    const base = { visitId: visit.id, locationId };
    await this.history.record(tx, actor, {
      ...base,
      subjectType: 'visit',
      subjectId: visit.id,
      eventCode: 'visit.opened',
      eventData: { plate: visit.plateSnapshot, customerName: visit.customerNameSnapshot },
    });
    await this.history.record(tx, actor, {
      ...base,
      subjectType: 'visit',
      subjectId: visit.id,
      eventCode: 'visit.handover.dropoff',
      eventData: { name: body.dropoff.name },
    });
    if (body.appointmentId) {
      await this.history.record(tx, actor, {
        ...base,
        subjectType: 'appointment',
        subjectId: body.appointmentId,
        eventCode: 'appointment.converted',
        eventData: {},
      });
    }
    return this.get(tx, actor, visit.id);
  }
}

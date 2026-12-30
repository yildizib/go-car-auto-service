import { ForbiddenException, Injectable } from '@nestjs/common';
import { and, asc, eq, gte, lt, sql } from 'drizzle-orm';
import type {
  AppointmentView,
  CancelAppointmentRequest,
  CreateAppointmentRequest,
  ListAppointmentsQuery,
  UpdateAppointmentRequest,
} from '@ge/contracts';
import type { Actor } from '../../auth/staff/current-actor.js';
import { appointment, customer, vehicle } from '../../db/schema/index.js';
import type { Tx } from '../../db/tx/tx-runner.js';
import { conflict, notFound, versionConflict } from '../common.js';
import { HistoryWriter } from '../history/history.writer.js';

type Row = typeof appointment.$inferSelect;

@Injectable()
export class AppointmentsService {
  constructor(private readonly history: HistoryWriter) {}

  async toViews(tx: Tx, actor: Actor, rows: Row[]): Promise<AppointmentView[]> {
    const customers = new Map<string, string>();
    const vehicles = new Map<string, string>();
    const cids = [...new Set(rows.flatMap((r) => (r.customerId ? [r.customerId] : [])))];
    const vids = [...new Set(rows.flatMap((r) => (r.vehicleId ? [r.vehicleId] : [])))];
    for (const id of cids) {
      const [c] = await tx
        .select({ name: customer.displayName })
        .from(customer)
        .where(and(eq(customer.id, id), eq(customer.tenantId, actor.tenantId)));
      if (c) customers.set(id, c.name);
    }
    for (const id of vids) {
      const [v] = await tx
        .select({ plate: vehicle.plate })
        .from(vehicle)
        .where(and(eq(vehicle.id, id), eq(vehicle.tenantId, actor.tenantId)));
      if (v) vehicles.set(id, v.plate);
    }
    return rows.map((r) => ({
      id: r.id,
      locationId: r.locationId,
      customer: r.customerId
        ? { id: r.customerId, label: customers.get(r.customerId) ?? '' }
        : null,
      vehicle: r.vehicleId ? { id: r.vehicleId, label: vehicles.get(r.vehicleId) ?? '' } : null,
      scheduledAt: r.scheduledAt.toISOString(),
      status: r.status,
      note: r.note,
      cancellationReason: r.cancellationReason,
      version: r.version,
    }));
  }

  async list(tx: Tx, actor: Actor, q: ListAppointmentsQuery): Promise<AppointmentView[]> {
    const rows = await tx
      .select()
      .from(appointment)
      .where(
        and(
          eq(appointment.tenantId, actor.tenantId),
          eq(appointment.locationId, q.locationId),
          gte(appointment.scheduledAt, new Date(q.from)),
          lt(appointment.scheduledAt, new Date(q.to)),
        ),
      )
      .orderBy(asc(appointment.scheduledAt), asc(appointment.id));
    return this.toViews(tx, actor, rows);
  }

  private async load(tx: Tx, actor: Actor, id: string): Promise<Row> {
    const [row] = await tx
      .select()
      .from(appointment)
      .where(and(eq(appointment.id, id), eq(appointment.tenantId, actor.tenantId)));
    if (!row) throw notFound();
    return row;
  }

  private assertLocation(actor: Actor, row: Row) {
    if (actor.activeLocationId !== row.locationId) {
      throw new ForbiddenException({ code: 'wrong_location' });
    }
  }

  private async assertRefs(
    tx: Tx,
    actor: Actor,
    ids: { customerId?: string | null; vehicleId?: string | null },
  ) {
    if (ids.customerId) {
      const [c] = await tx
        .select({ status: customer.status })
        .from(customer)
        .where(and(eq(customer.id, ids.customerId), eq(customer.tenantId, actor.tenantId)));
      if (!c) throw notFound();
      if (c.status !== 'active') throw conflict('customer_inactive');
    }
    if (ids.vehicleId) {
      const [v] = await tx
        .select({ status: vehicle.status })
        .from(vehicle)
        .where(and(eq(vehicle.id, ids.vehicleId), eq(vehicle.tenantId, actor.tenantId)));
      if (!v) throw notFound();
      if (v.status !== 'active') throw conflict('vehicle_inactive');
    }
  }

  async create(tx: Tx, actor: Actor, body: CreateAppointmentRequest): Promise<AppointmentView> {
    const locationId = actor.activeLocationId as string;
    await this.assertRefs(tx, actor, body);
    const [row] = await tx
      .insert(appointment)
      .values({
        tenantId: actor.tenantId,
        locationId,
        scheduledAt: new Date(body.scheduledAt),
        customerId: body.customerId ?? null,
        vehicleId: body.vehicleId ?? null,
        note: body.note ?? null,
      })
      .returning();
    const created = row as Row;
    await this.history.record(tx, actor, {
      subjectType: 'appointment',
      subjectId: created.id,
      eventCode: 'appointment.created',
      eventData: { scheduledAt: body.scheduledAt },
      locationId,
    });
    return (await this.toViews(tx, actor, [created]))[0] as AppointmentView;
  }

  async update(
    tx: Tx,
    actor: Actor,
    id: string,
    body: UpdateAppointmentRequest,
  ): Promise<AppointmentView> {
    const before = await this.load(tx, actor, id);
    this.assertLocation(actor, before);
    if (before.status !== 'scheduled') throw conflict('appointment_not_scheduled');
    if (before.version !== body.version) throw versionConflict();
    await this.assertRefs(tx, actor, body);

    const [after] = await tx
      .update(appointment)
      .set({
        scheduledAt: body.scheduledAt ? new Date(body.scheduledAt) : before.scheduledAt,
        customerId: body.customerId === undefined ? before.customerId : body.customerId,
        vehicleId: body.vehicleId === undefined ? before.vehicleId : body.vehicleId,
        note: body.note === undefined ? before.note : body.note,
        updatedAt: new Date(),
        version: sql`${appointment.version} + 1`,
      })
      .where(
        and(
          eq(appointment.id, id),
          eq(appointment.tenantId, actor.tenantId),
          eq(appointment.version, body.version),
          eq(appointment.status, 'scheduled'),
        ),
      )
      .returning();
    if (!after) throw versionConflict();
    await this.history.record(tx, actor, {
      subjectType: 'appointment',
      subjectId: id,
      eventCode: 'appointment.updated',
      eventData: { scheduledAt: after.scheduledAt.toISOString() },
      locationId: after.locationId,
    });
    return (await this.toViews(tx, actor, [after]))[0] as AppointmentView;
  }

  async cancel(
    tx: Tx,
    actor: Actor,
    id: string,
    body: CancelAppointmentRequest,
  ): Promise<AppointmentView> {
    const before = await this.load(tx, actor, id);
    this.assertLocation(actor, before);
    if (before.status !== 'scheduled') throw conflict('appointment_not_scheduled');
    if (before.version !== body.version) throw versionConflict();
    const [after] = await tx
      .update(appointment)
      .set({
        status: 'canceled',
        cancellationReason: body.reason,
        updatedAt: new Date(),
        version: sql`${appointment.version} + 1`,
      })
      .where(
        and(
          eq(appointment.id, id),
          eq(appointment.tenantId, actor.tenantId),
          eq(appointment.version, body.version),
          eq(appointment.status, 'scheduled'),
        ),
      )
      .returning();
    if (!after) throw versionConflict();
    await this.history.record(tx, actor, {
      subjectType: 'appointment',
      subjectId: id,
      eventCode: 'appointment.canceled',
      eventData: { reason: body.reason },
      locationId: after.locationId,
    });
    return (await this.toViews(tx, actor, [after]))[0] as AppointmentView;
  }
}

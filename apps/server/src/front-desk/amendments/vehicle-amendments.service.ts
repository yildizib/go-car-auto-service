import { BadRequestException, Injectable } from '@nestjs/common';
import { and, eq, sql } from 'drizzle-orm';
import type { AmendVehicleRequest, VehicleAmendedData, VehicleView } from '@ge/contracts';
import type { Actor } from '../../auth/staff/current-actor.js';
import { normalizePlate, normalizeVin } from '../../common/normalize.js';
import { recordAmendment, serviceVisit, vehicle } from '../../db/schema/index.js';
import type { Tx } from '../../db/tx/tx-runner.js';
import { isUniqueViolation } from '../../tenant-admin/common.js';
import { conflict, versionConflict } from '../common.js';
import { HistoryWriter } from '../history/history.writer.js';
import { searchText, VehiclesService } from '../vehicles/vehicles.service.js';

const FIELDS = ['plate', 'vin', 'make', 'model', 'year'] as const;

/** Corrects a delivered vehicle with a reason. The ordinary `PATCH` stays locked for such vehicles. */
@Injectable()
export class VehicleAmendmentsService {
  constructor(
    private readonly vehicles: VehiclesService,
    private readonly history: HistoryWriter,
  ) {}

  async amend(tx: Tx, actor: Actor, id: string, body: AmendVehicleRequest): Promise<VehicleView> {
    const before = await this.vehicles.load(tx, actor, id);
    if (before.version !== body.version) throw versionConflict();

    const [closed] = await tx
      .select({ id: serviceVisit.id })
      .from(serviceVisit)
      .where(and(eq(serviceVisit.vehicleId, id), eq(serviceVisit.status, 'closed')))
      .limit(1);
    if (!closed) throw conflict('vehicle_not_delivered');

    const fields = FIELDS.filter((k) => body[k] !== undefined && body[k] !== before[k]);
    if (fields.length === 0) throw new BadRequestException({ code: 'no_change' });
    const was: Record<string, unknown> = {};
    const now: Record<string, unknown> = {};
    for (const k of fields) {
      was[k] = before[k];
      now[k] = body[k];
    }

    const next = {
      plate: body.plate ?? before.plate,
      vin: body.vin === undefined ? before.vin : body.vin,
      make: body.make === undefined ? before.make : body.make,
      model: body.model === undefined ? before.model : body.model,
      year: body.year === undefined ? before.year : body.year,
    };
    let after: typeof before | undefined;
    try {
      [after] = await tx
        .update(vehicle)
        .set({
          ...next,
          normalizedPlate: normalizePlate(next.plate),
          normalizedVin: next.vin ? normalizeVin(next.vin) : null,
          searchText: searchText(next),
          updatedAt: new Date(),
          version: sql`${vehicle.version} + 1`,
        })
        .where(
          and(
            eq(vehicle.id, id),
            eq(vehicle.tenantId, actor.tenantId),
            eq(vehicle.version, body.version),
          ),
        )
        .returning();
    } catch (error) {
      if (isUniqueViolation(error)) throw conflict('vin_taken');
      throw error;
    }
    if (!after) throw versionConflict();

    await tx.insert(recordAmendment).values({
      tenantId: actor.tenantId,
      vehicleId: id,
      beforeData: was,
      afterData: now,
      reason: body.reason,
      actorUserId: actor.userId,
    });
    const data: VehicleAmendedData = {
      fields: [...fields],
      before: was,
      after: now,
      reason: body.reason,
    };
    await this.history.record(tx, actor, {
      subjectType: 'vehicle',
      subjectId: id,
      eventCode: 'vehicle.amended',
      eventData: data,
    });
    return this.vehicles.view(tx, actor, after);
  }
}

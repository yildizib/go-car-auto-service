import { Injectable } from '@nestjs/common';
import { and, desc, eq, inArray, isNull, ne, or, sql } from 'drizzle-orm';
import type {
  CreateVehicleRequest,
  SetVehicleCustomerRequest,
  UpdateVehicleRequest,
  VehicleSearchResult,
  VehicleView,
} from '@ge/contracts';
import type { Actor } from '../../auth/staff/current-actor.js';
import { foldSearch, normalizePlate, normalizeVin } from '../../common/normalize.js';
import { customer, serviceVisit, vehicle, vehicleCustomer } from '../../db/schema/index.js';
import type { Tx } from '../../db/tx/tx-runner.js';
import { isUniqueViolation } from '../../tenant-admin/common.js';
import { conflict, likeContains, notFound, SEARCH_LIMIT, versionConflict } from '../common.js';

type VehicleRow = typeof vehicle.$inferSelect;

const searchText = (v: {
  plate: string;
  vin?: string | null;
  make?: string | null;
  model?: string | null;
}) =>
  foldSearch([v.plate, normalizePlate(v.plate), v.vin, v.make, v.model].filter(Boolean).join(' '));

@Injectable()
export class VehiclesService {
  async search(tx: Tx, actor: Actor, q: string | undefined): Promise<VehicleSearchResult[]> {
    const folded = foldSearch(q ?? '');
    const plate = normalizePlate(q ?? '');
    const vin = normalizeVin(q ?? '');
    const rows = await tx
      .select()
      .from(vehicle)
      .where(
        and(
          eq(vehicle.tenantId, actor.tenantId),
          folded === ''
            ? undefined
            : or(
                sql`${vehicle.searchText} like ${likeContains(folded)}`,
                plate.length >= 2
                  ? sql`${vehicle.normalizedPlate} like ${likeContains(plate)}`
                  : undefined,
                vin.length >= 3
                  ? sql`${vehicle.normalizedVin} like ${likeContains(vin)}`
                  : undefined,
              ),
        ),
      )
      .orderBy(desc(vehicle.createdAt), vehicle.id)
      .limit(SEARCH_LIMIT);
    const owners = await this.owners(
      tx,
      actor,
      rows.map((r) => r.id),
    );
    return rows.map((r) => ({
      id: r.id,
      plate: r.plate,
      make: r.make,
      model: r.model,
      status: r.status,
      currentCustomer: owners.get(r.id) ?? null,
    }));
  }

  private async owners(
    tx: Tx,
    actor: Actor,
    vehicleIds: string[],
  ): Promise<Map<string, { id: string; displayName: string }>> {
    const map = new Map<string, { id: string; displayName: string }>();
    if (vehicleIds.length === 0) return map;
    const rows = await tx
      .select({
        vehicleId: vehicleCustomer.vehicleId,
        id: customer.id,
        displayName: customer.displayName,
      })
      .from(vehicleCustomer)
      .innerJoin(customer, eq(customer.id, vehicleCustomer.customerId))
      .where(
        and(
          eq(vehicleCustomer.tenantId, actor.tenantId),
          inArray(vehicleCustomer.vehicleId, vehicleIds),
          isNull(vehicleCustomer.validTo),
        ),
      );
    for (const r of rows) map.set(r.vehicleId, { id: r.id, displayName: r.displayName });
    return map;
  }

  private async view(tx: Tx, actor: Actor, row: VehicleRow): Promise<VehicleView> {
    const owner = (await this.owners(tx, actor, [row.id])).get(row.id) ?? null;
    return {
      id: row.id,
      plate: row.plate,
      vin: row.vin,
      make: row.make,
      model: row.model,
      year: row.year,
      status: row.status,
      currentCustomer: owner,
      vinWarning: row.normalizedVin === null || row.normalizedVin.length !== 17,
      version: row.version,
    };
  }

  private async load(tx: Tx, actor: Actor, id: string): Promise<VehicleRow> {
    const [row] = await tx
      .select()
      .from(vehicle)
      .where(and(eq(vehicle.id, id), eq(vehicle.tenantId, actor.tenantId)));
    if (!row) throw notFound();
    return row;
  }

  async get(tx: Tx, actor: Actor, id: string): Promise<VehicleView> {
    return this.view(tx, actor, await this.load(tx, actor, id));
  }

  private async assertVinFree(tx: Tx, actor: Actor, normalized: string, exceptId?: string) {
    const [taken] = await tx
      .select({ id: vehicle.id })
      .from(vehicle)
      .where(
        and(
          eq(vehicle.tenantId, actor.tenantId),
          eq(vehicle.normalizedVin, normalized),
          exceptId ? ne(vehicle.id, exceptId) : undefined,
        ),
      )
      .limit(1);
    if (taken) throw conflict('vin_taken');
  }

  async create(tx: Tx, actor: Actor, body: CreateVehicleRequest): Promise<VehicleView> {
    const vin = body.vin ?? null;
    const normalizedVin = vin ? normalizeVin(vin) : null;
    if (normalizedVin) await this.assertVinFree(tx, actor, normalizedVin);
    if (body.customerId) await this.activeCustomer(tx, actor, body.customerId);
    let created: VehicleRow;
    try {
      [created] = (await tx
        .insert(vehicle)
        .values({
          tenantId: actor.tenantId,
          plate: body.plate,
          normalizedPlate: normalizePlate(body.plate),
          vin,
          normalizedVin,
          make: body.make ?? null,
          model: body.model ?? null,
          year: body.year ?? null,
          searchText: searchText({ ...body, vin }),
        })
        .returning()) as [VehicleRow];
    } catch (error) {
      if (isUniqueViolation(error)) throw conflict('vin_taken');
      throw error;
    }
    if (body.customerId) {
      await tx
        .insert(vehicleCustomer)
        .values({ tenantId: actor.tenantId, vehicleId: created.id, customerId: body.customerId });
    }
    return this.view(tx, actor, created);
  }

  private async activeCustomer(tx: Tx, actor: Actor, customerId: string) {
    const [c] = await tx
      .select({ id: customer.id, status: customer.status })
      .from(customer)
      .where(and(eq(customer.id, customerId), eq(customer.tenantId, actor.tenantId)));
    if (!c) throw notFound();
    if (c.status !== 'active') throw conflict('customer_inactive');
  }

  async update(tx: Tx, actor: Actor, id: string, body: UpdateVehicleRequest): Promise<VehicleView> {
    const before = await this.load(tx, actor, id);
    if (before.version !== body.version) throw versionConflict();

    const edits = ['plate', 'vin', 'make', 'model', 'year'] as const;
    if (edits.some((k) => body[k] !== undefined)) {
      const [closed] = await tx
        .select({ id: serviceVisit.id })
        .from(serviceVisit)
        .where(and(eq(serviceVisit.vehicleId, id), eq(serviceVisit.status, 'closed')))
        .limit(1);
      if (closed) throw conflict('vehicle_locked');
    }
    if (body.status === 'inactive' && before.status !== 'inactive') {
      const [open] = await tx
        .select({ id: serviceVisit.id })
        .from(serviceVisit)
        .where(and(eq(serviceVisit.vehicleId, id), eq(serviceVisit.status, 'open')))
        .limit(1);
      if (open) throw conflict('has_open_visit');
    }

    const next = {
      plate: body.plate ?? before.plate,
      vin: body.vin === undefined ? before.vin : body.vin,
      make: body.make === undefined ? before.make : body.make,
      model: body.model === undefined ? before.model : body.model,
      year: body.year === undefined ? before.year : body.year,
    };
    const normalizedVin = next.vin ? normalizeVin(next.vin) : null;
    if (normalizedVin && normalizedVin !== before.normalizedVin) {
      await this.assertVinFree(tx, actor, normalizedVin, id);
    }
    let after: VehicleRow | undefined;
    try {
      [after] = await tx
        .update(vehicle)
        .set({
          ...next,
          normalizedPlate: normalizePlate(next.plate),
          normalizedVin,
          status: body.status ?? before.status,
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
    return this.view(tx, actor, after);
  }

  /** Ends the open association and starts a new one; the vehicle `version` serialises callers. */
  async setCustomer(
    tx: Tx,
    actor: Actor,
    id: string,
    body: SetVehicleCustomerRequest,
  ): Promise<VehicleView> {
    const before = await this.load(tx, actor, id);
    await this.activeCustomer(tx, actor, body.customerId);
    const [bumped] = await tx
      .update(vehicle)
      .set({ updatedAt: new Date(), version: sql`${vehicle.version} + 1` })
      .where(
        and(
          eq(vehicle.id, id),
          eq(vehicle.tenantId, actor.tenantId),
          eq(vehicle.version, body.version),
        ),
      )
      .returning();
    if (!bumped) throw versionConflict();

    const owner = (await this.owners(tx, actor, [before.id])).get(before.id);
    if (owner?.id !== body.customerId) {
      await tx
        .update(vehicleCustomer)
        .set({
          validTo: sql`now()`,
          updatedAt: new Date(),
          version: sql`${vehicleCustomer.version} + 1`,
        })
        .where(and(eq(vehicleCustomer.vehicleId, id), isNull(vehicleCustomer.validTo)));
      await tx
        .insert(vehicleCustomer)
        .values({ tenantId: actor.tenantId, vehicleId: id, customerId: body.customerId });
    }
    return this.view(tx, actor, bumped);
  }
}

import { Injectable } from '@nestjs/common';
import { and, asc, eq, sql } from 'drizzle-orm';
import type { CreateLocationRequest, LocationView, UpdateLocationRequest } from '@ge/contracts';
import { AuditWriter } from '../../audit/audit.writer.js';
import type { Actor } from '../../auth/staff/current-actor.js';
import { location } from '../../db/schema/index.js';
import type { Tx } from '../../db/tx/tx-runner.js';
import { notFound, versionConflict } from '../common.js';

const columns = {
  id: location.id,
  name: location.name,
  timeZone: location.timeZone,
  status: location.status,
  version: location.version,
};

@Injectable()
export class LocationsService {
  constructor(private readonly audit: AuditWriter) {}

  list(tx: Tx, actor: Actor): Promise<LocationView[]> {
    return tx
      .select(columns)
      .from(location)
      .where(eq(location.tenantId, actor.tenantId))
      .orderBy(asc(location.name), asc(location.id));
  }

  async create(tx: Tx, actor: Actor, body: CreateLocationRequest): Promise<LocationView> {
    const [created] = await tx
      .insert(location)
      .values({ tenantId: actor.tenantId, name: body.name, timeZone: body.timeZone })
      .returning(columns);
    await this.audit.write(tx, {
      action: 'location.created',
      tenantId: actor.tenantId,
      actorUserId: actor.userId,
      locationId: created!.id,
      subjectType: 'location',
      subjectId: created!.id,
      after: created,
    });
    return created!;
  }

  async update(
    tx: Tx,
    actor: Actor,
    id: string,
    body: UpdateLocationRequest,
  ): Promise<LocationView> {
    const [before] = await tx
      .select(columns)
      .from(location)
      .where(and(eq(location.id, id), eq(location.tenantId, actor.tenantId)));
    if (!before) throw notFound();

    const [after] = await tx
      .update(location)
      .set({
        ...(body.name === undefined ? {} : { name: body.name }),
        ...(body.timeZone === undefined ? {} : { timeZone: body.timeZone }),
        ...(body.status === undefined ? {} : { status: body.status }),
        updatedAt: new Date(),
        version: sql`${location.version} + 1`,
      })
      .where(
        and(
          eq(location.id, id),
          eq(location.tenantId, actor.tenantId),
          eq(location.version, body.version),
        ),
      )
      .returning(columns);
    if (!after) throw versionConflict();
    await this.audit.write(tx, {
      action: 'location.updated',
      tenantId: actor.tenantId,
      actorUserId: actor.userId,
      locationId: id,
      subjectType: 'location',
      subjectId: id,
      before,
      after,
    });
    return after;
  }
}

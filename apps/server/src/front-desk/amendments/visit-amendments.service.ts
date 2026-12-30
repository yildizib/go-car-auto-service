import { BadRequestException, ForbiddenException, Injectable } from '@nestjs/common';
import { and, eq, sql } from 'drizzle-orm';
import type { AmendVisitRequest, VisitAmendedData, VisitDetailView } from '@ge/contracts';
import type { Actor } from '../../auth/staff/current-actor.js';
import { recordAmendment, serviceVisit } from '../../db/schema/index.js';
import type { Tx } from '../../db/tx/tx-runner.js';
import { conflict, notFound, versionConflict } from '../common.js';
import { HistoryWriter } from '../history/history.writer.js';
import { VisitsService } from '../visits/visits.service.js';

const FIELDS = [
  'resultSummary',
  'odometerKm',
  'odometerUnavailableReason',
  'pendingItemsReason',
] as const;

/** Corrects a closed visit with a reason. The lock trigger lets only these columns through. */
@Injectable()
export class VisitAmendmentsService {
  constructor(
    private readonly history: HistoryWriter,
    private readonly visits: VisitsService,
  ) {}

  /** Lock, then 404 → 403 wrong_location → 409 visit_not_closed → 409 version_conflict → 400 no_change. */
  async amend(
    tx: Tx,
    actor: Actor,
    visitId: string,
    body: AmendVisitRequest,
  ): Promise<VisitDetailView> {
    const [visit] = await tx
      .select()
      .from(serviceVisit)
      .where(and(eq(serviceVisit.id, visitId), eq(serviceVisit.tenantId, actor.tenantId)))
      .for('update');
    if (!visit) throw notFound();
    if (actor.activeLocationId !== visit.locationId) {
      throw new ForbiddenException({ code: 'wrong_location' });
    }
    if (visit.status !== 'closed') throw conflict('visit_not_closed');
    if (visit.version !== body.version) throw versionConflict();

    const next = {
      resultSummary: body.resultSummary ?? visit.resultSummary,
      pendingItemsReason:
        body.pendingItemsReason === undefined ? visit.pendingItemsReason : body.pendingItemsReason,
      odometerKm:
        body.odometerKm ?? (body.odometerUnavailableReason === undefined ? visit.odometerKm : null),
      odometerUnavailableReason:
        body.odometerUnavailableReason ??
        (body.odometerKm === undefined ? visit.odometerUnavailableReason : null),
    };
    const fields = FIELDS.filter((k) => next[k] !== visit[k]);
    if (fields.length === 0) throw new BadRequestException({ code: 'no_change' });
    const was: Record<string, unknown> = {};
    const now: Record<string, unknown> = {};
    for (const k of fields) {
      was[k] = visit[k];
      now[k] = next[k];
    }

    await tx.execute(sql`select set_config('app.amendment', 'on', true)`);
    const changed = await tx
      .update(serviceVisit)
      .set({ ...next, updatedAt: sql`now()`, version: sql`${serviceVisit.version} + 1` })
      .where(and(eq(serviceVisit.id, visit.id), eq(serviceVisit.version, visit.version)))
      .returning({ id: serviceVisit.id });
    if (changed.length === 0) throw versionConflict();

    await tx.insert(recordAmendment).values({
      tenantId: actor.tenantId,
      visitId,
      beforeData: was,
      afterData: now,
      reason: body.reason,
      actorUserId: actor.userId,
    });
    const data: VisitAmendedData = {
      fields: [...fields],
      before: was,
      after: now,
      reason: body.reason,
    };
    await this.history.record(tx, actor, {
      subjectType: 'visit',
      subjectId: visitId,
      visitId,
      eventCode: 'visit.amended',
      eventData: data,
      locationId: visit.locationId,
    });
    return this.visits.get(tx, actor, visitId);
  }
}

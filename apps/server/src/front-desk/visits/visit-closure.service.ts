import { BadRequestException, ForbiddenException, Injectable } from '@nestjs/common';
import { and, eq, isNull, sql } from 'drizzle-orm';
import type { CancelVisitRequest, CloseVisitRequest, VisitDetailView } from '@ge/contracts';
import type { Actor } from '../../auth/staff/current-actor.js';
import {
  operationChecklistItem,
  operationPart,
  serviceOperation,
  serviceVisit,
  visitHandover,
} from '../../db/schema/index.js';
import type { Tx } from '../../db/tx/tx-runner.js';
import { conflict, notFound, versionConflict } from '../common.js';
import { HistoryWriter } from '../history/history.writer.js';
import { VisitsService } from './visits.service.js';

type VisitRow = typeof serviceVisit.$inferSelect;

/** Closes (hands over) or cancels an open visit. The locked visit row serialises every writer. */
@Injectable()
export class VisitClosureService {
  constructor(
    private readonly history: HistoryWriter,
    private readonly visits: VisitsService,
  ) {}

  async close(
    tx: Tx,
    actor: Actor,
    visitId: string,
    body: CloseVisitRequest,
  ): Promise<VisitDetailView> {
    const visit = await this.lockOpenVisit(tx, actor, visitId, body.version);
    const counts = await this.counts(tx, visitId);
    if (counts.pendingItems > 0 && !body.pendingItemsReason) {
      throw new BadRequestException({ code: 'pending_reason_required' });
    }
    await this.transition(tx, visit, {
      status: 'closed',
      resultSummary: body.resultSummary,
      pendingItemsReason: counts.pendingItems > 0 ? (body.pendingItemsReason ?? null) : null,
      closedAt: new Date(),
    });
    await tx.insert(visitHandover).values({
      tenantId: actor.tenantId,
      visitId,
      kind: 'pickup',
      name: body.pickupName,
      staffMembershipId: actor.membershipId,
    });
    await this.record(tx, actor, visit, 'visit.closed', counts);
    return this.visits.get(tx, actor, visitId);
  }

  async cancel(
    tx: Tx,
    actor: Actor,
    visitId: string,
    body: CancelVisitRequest,
  ): Promise<VisitDetailView> {
    const visit = await this.lockOpenVisit(tx, actor, visitId, body.version);
    await this.transition(tx, visit, {
      status: 'canceled',
      cancellationReason: body.cancellationReason,
    });
    await this.record(tx, actor, visit, 'visit.canceled', {});
    return this.visits.get(tx, actor, visitId);
  }

  /** Lock, then 404 → 403 wrong_location → 409 visit_not_open → 409 version_conflict. */
  private async lockOpenVisit(
    tx: Tx,
    actor: Actor,
    visitId: string,
    version: number,
  ): Promise<VisitRow> {
    const [visit] = await tx
      .select()
      .from(serviceVisit)
      .where(and(eq(serviceVisit.id, visitId), eq(serviceVisit.tenantId, actor.tenantId)))
      .for('update');
    if (!visit) throw notFound();
    if (actor.activeLocationId !== visit.locationId) {
      throw new ForbiddenException({ code: 'wrong_location' });
    }
    if (visit.status !== 'open') throw conflict('visit_not_open');
    if (visit.version !== version) throw versionConflict();
    return visit;
  }

  private async counts(
    tx: Tx,
    visitId: string,
  ): Promise<{ operations: number; parts: number; pendingItems: number }> {
    const live = and(eq(serviceOperation.visitId, visitId), isNull(serviceOperation.voidedAt));
    const [ops] = await tx
      .select({ n: sql<number>`count(*)::int` })
      .from(serviceOperation)
      .where(live);
    const [parts] = await tx
      .select({ n: sql<number>`count(*)::int` })
      .from(operationPart)
      .innerJoin(serviceOperation, eq(serviceOperation.id, operationPart.operationId))
      .where(and(live, isNull(operationPart.voidedAt)));
    const [pending] = await tx
      .select({ n: sql<number>`count(*)::int` })
      .from(operationChecklistItem)
      .innerJoin(serviceOperation, eq(serviceOperation.id, operationChecklistItem.operationId))
      .where(and(live, eq(operationChecklistItem.status, 'pending')));
    return {
      operations: ops?.n ?? 0,
      parts: parts?.n ?? 0,
      pendingItems: pending?.n ?? 0,
    };
  }

  private async transition(
    tx: Tx,
    visit: VisitRow,
    set: Partial<typeof serviceVisit.$inferInsert>,
  ): Promise<void> {
    const changed = await tx
      .update(serviceVisit)
      .set({ ...set, updatedAt: sql`now()`, version: sql`${serviceVisit.version} + 1` })
      .where(and(eq(serviceVisit.id, visit.id), eq(serviceVisit.version, visit.version)))
      .returning({ id: serviceVisit.id });
    if (changed.length === 0) throw versionConflict();
  }

  private record(
    tx: Tx,
    actor: Actor,
    visit: VisitRow,
    eventCode: string,
    eventData: Record<string, unknown>,
  ): Promise<void> {
    return this.history.record(tx, actor, {
      subjectType: 'visit',
      subjectId: visit.id,
      visitId: visit.id,
      eventCode,
      eventData,
      locationId: visit.locationId,
    });
  }
}

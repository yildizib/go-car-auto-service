import { Injectable } from '@nestjs/common';
import { and, desc, eq, type SQL } from 'drizzle-orm';
import type { HistoryEntry } from '@ge/contracts';
import type { Actor } from '../../auth/staff/current-actor.js';
import { recordHistory, tenantMembership } from '../../db/schema/index.js';
import type { Tx } from '../../db/tx/tx-runner.js';

/** Reads the business timeline, newest first, with the acting staff member's name. */
@Injectable()
export class HistoryReader {
  async timeline(tx: Tx, actor: Actor, filter: SQL | undefined): Promise<HistoryEntry[]> {
    const rows = await tx
      .select({
        id: recordHistory.id,
        eventCode: recordHistory.eventCode,
        eventData: recordHistory.eventData,
        actorName: tenantMembership.displayName,
        occurredAt: recordHistory.occurredAt,
        locationId: recordHistory.locationId,
        visitId: recordHistory.visitId,
        subjectType: recordHistory.subjectType,
        subjectId: recordHistory.subjectId,
      })
      .from(recordHistory)
      .innerJoin(tenantMembership, eq(tenantMembership.id, recordHistory.actorMembershipId))
      .where(and(eq(recordHistory.tenantId, actor.tenantId), filter))
      .orderBy(desc(recordHistory.occurredAt), desc(recordHistory.id));
    return rows.map((r) => ({
      ...r,
      eventData: r.eventData as Record<string, unknown>,
      occurredAt: r.occurredAt.toISOString(),
    }));
  }
}

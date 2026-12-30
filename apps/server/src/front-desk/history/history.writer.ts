import { Injectable } from '@nestjs/common';
import type { Actor } from '../../auth/staff/current-actor.js';
import { recordHistory } from '../../db/schema/index.js';
import type { Tx } from '../../db/tx/tx-runner.js';

export interface HistoryEvent {
  subjectType: 'customer' | 'vehicle' | 'appointment' | 'visit' | 'template';
  subjectId: string;
  visitId?: string;
  eventCode: string;
  eventData: Record<string, unknown>;
  locationId?: string;
}

/** Appends a business timeline row inside the caller's transaction; the server clock sets `occurred_at`. */
@Injectable()
export class HistoryWriter {
  async record(tx: Tx, actor: Actor, event: HistoryEvent): Promise<void> {
    await tx.insert(recordHistory).values({
      tenantId: actor.tenantId,
      subjectType: event.subjectType,
      subjectId: event.subjectId,
      visitId: event.visitId ?? null,
      eventCode: event.eventCode,
      eventData: event.eventData,
      actorMembershipId: actor.membershipId,
      locationId: event.locationId ?? actor.activeLocationId,
    });
  }
}

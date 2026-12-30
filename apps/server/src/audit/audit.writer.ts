import { Injectable } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { auditEvent } from '../db/schema/index.js';
import type { Tx } from '../db/tx/tx-runner.js';

export interface AuditEntry {
  action: string;
  tenantId?: string | null;
  actorUserId?: string | null;
  locationId?: string | null;
  /** Set on every row written through a platform support session. */
  supportSessionId?: string | null;
  subjectType?: string;
  subjectId?: string;
  before?: unknown;
  after?: unknown;
  reason?: string;
}

/** Appends to the audit trail inside the caller's transaction, so the row commits with the change. */
@Injectable()
export class AuditWriter {
  async write(tx: Tx, entry: AuditEntry): Promise<void> {
    await tx.insert(auditEvent).values({
      action: entry.action,
      tenantId: entry.tenantId ?? null,
      actorUserId: entry.actorUserId ?? null,
      locationId: entry.locationId ?? null,
      supportSessionId: entry.supportSessionId ?? null,
      subjectType: entry.subjectType ?? null,
      subjectId: entry.subjectId ?? null,
      beforeData: entry.before ?? null,
      afterData: entry.after ?? null,
      reason: entry.reason ?? null,
      requestId: sql`nullif(current_setting('app.request_id', true), '')::uuid`,
    });
  }
}

import { ForbiddenException, Injectable } from '@nestjs/common';
import { eq, and, sql } from 'drizzle-orm';
import { AuditWriter } from '../../audit/audit.writer.js';
import type { Actor } from '../../auth/staff/current-actor.js';
import { supportSession } from '../../db/schema/index.js';
import { TxRunner, type Tx } from '../../db/tx/tx-runner.js';

/**
 * The context the existing tenant read services run with. A platform admin holds no tenant
 * permission and no membership: only the session's tenant, so the read services scope every
 * query to it. Platform identity is never mapped to a tenant role.
 */
export function syntheticActor(tenantId: string, adminId: string, sessionId: string): Actor {
  return {
    userId: adminId,
    sessionId,
    tenantId,
    membershipId: '',
    activeLocationId: null,
    permissions: new Set(),
  };
}

type Outcome<T> = { denied: true } | { denied: false; value: T };

/**
 * The one door for support reads. Per read, in one platform transaction: check the session,
 * write the audit row, then switch the transaction to read-only and run the read. If the audit
 * write fails the read fails; a denial commits its own audit row and then answers 403.
 */
@Injectable()
export class SupportReadService {
  constructor(
    private readonly txRunner: TxRunner,
    private readonly audit: AuditWriter,
  ) {}

  async read<T>(
    requestId: string,
    adminId: string,
    sessionId: string,
    resource: string,
    detail: unknown,
    fn: (tx: Tx, actor: Actor) => Promise<T>,
  ): Promise<T> {
    const outcome = await this.txRunner.platform<Outcome<T>>(
      { userId: adminId, requestId },
      async (tx) => {
        const [row] = await tx
          .select({
            tenantId: supportSession.tenantId,
            active: sql<boolean>`(${supportSession.endedAt} is null and ${supportSession.expiresAt} > now())`,
          })
          .from(supportSession)
          .where(and(eq(supportSession.id, sessionId), eq(supportSession.platformUserId, adminId)));

        if (!row?.active) {
          await this.audit.write(tx, {
            action: 'support.read.denied',
            tenantId: row?.tenantId ?? null,
            actorUserId: adminId,
            supportSessionId: row ? sessionId : null,
            subjectType: resource,
            after: { sessionId, ...(detail && typeof detail === 'object' ? { detail } : {}) },
          });
          return { denied: true };
        }

        await this.audit.write(tx, {
          action: 'support.read',
          tenantId: row.tenantId,
          actorUserId: adminId,
          supportSessionId: sessionId,
          subjectType: resource,
          after: detail,
        });
        await tx.execute(sql`set local transaction_read_only = on`);
        await tx.execute(sql`select set_config('app.tenant_id', ${row.tenantId}, true)`);
        return {
          denied: false,
          value: await fn(tx, syntheticActor(row.tenantId, adminId, sessionId)),
        };
      },
    );
    // Thrown only after the transaction committed, so the denial row is kept.
    if (outcome.denied) throw new ForbiddenException({ code: 'support_session_inactive' });
    return outcome.value;
  }
}

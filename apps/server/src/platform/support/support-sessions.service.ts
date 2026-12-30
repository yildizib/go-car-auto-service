import { Injectable } from '@nestjs/common';
import type { StartSupportSessionRequest, SupportSession } from '@ge/contracts';
import { and, desc, eq, sql } from 'drizzle-orm';
import { AuditWriter } from '../../audit/audit.writer.js';
import { supportSession, tenant } from '../../db/schema/index.js';
import { TxRunner, type Tx } from '../../db/tx/tx-runner.js';
import { conflict, notFound } from '../../tenant-admin/common.js';
import { sessionState } from './session-state.js';

/** Most sessions an admin may have open at once. */
export const MAX_ACTIVE_SESSIONS = 3;

@Injectable()
export class SupportSessionsService {
  constructor(
    private readonly txRunner: TxRunner,
    private readonly audit: AuditWriter,
  ) {}

  start(
    requestId: string,
    adminId: string,
    body: StartSupportSessionRequest,
  ): Promise<SupportSession> {
    return this.txRunner.platform({ userId: adminId, requestId }, async (tx) => {
      const [site] = await tx
        .select({ id: tenant.id })
        .from(tenant)
        .where(eq(tenant.id, body.tenantId));
      if (!site) throw notFound();
      // Serialize one admin's concurrent starts so the limit cannot be raced past.
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`support:${adminId}`}))`);
      const open = await tx
        .select({ n: sql<number>`count(*)::int` })
        .from(supportSession)
        .where(
          and(
            eq(supportSession.platformUserId, adminId),
            sql`${supportSession.endedAt} is null and ${supportSession.expiresAt} > now()`,
          ),
        );
      if ((open[0]?.n ?? 0) >= MAX_ACTIVE_SESSIONS) throw conflict('too_many_sessions');
      const [row] = await tx
        .insert(supportSession)
        .values({
          tenantId: body.tenantId,
          platformUserId: adminId,
          reason: body.reason,
          expiresAt: sql`now() + make_interval(mins => ${body.durationMinutes})`,
        })
        .returning({ id: supportSession.id });
      await this.audit.write(tx, {
        action: 'support.session.started',
        tenantId: body.tenantId,
        actorUserId: adminId,
        supportSessionId: row!.id,
        subjectType: 'support_session',
        subjectId: row!.id,
        reason: body.reason,
        after: { durationMinutes: body.durationMinutes },
      });
      return (await this.views(tx, adminId, row!.id))[0]!;
    });
  }

  list(requestId: string, adminId: string): Promise<SupportSession[]> {
    return this.txRunner.platform({ userId: adminId, requestId }, (tx) => this.views(tx, adminId));
  }

  /** Idempotent: ending an ended session returns it unchanged and writes no second audit row. */
  end(requestId: string, adminId: string, id: string): Promise<SupportSession> {
    return this.txRunner.platform({ userId: adminId, requestId }, async (tx) => {
      const [current] = await tx
        .select()
        .from(supportSession)
        .where(and(eq(supportSession.id, id), eq(supportSession.platformUserId, adminId)));
      if (!current) throw notFound();
      if (!current.endedAt) {
        await tx
          .update(supportSession)
          .set({ endedAt: sql`now()` })
          .where(eq(supportSession.id, id));
        await this.audit.write(tx, {
          action: 'support.session.ended',
          tenantId: current.tenantId,
          actorUserId: adminId,
          supportSessionId: id,
          subjectType: 'support_session',
          subjectId: id,
        });
      }
      return (await this.views(tx, adminId, id))[0]!;
    });
  }

  private async views(tx: Tx, adminId: string, id?: string): Promise<SupportSession[]> {
    const rows = await tx
      .select({
        id: supportSession.id,
        tenantId: supportSession.tenantId,
        tenantName: tenant.name,
        reason: supportSession.reason,
        createdAt: supportSession.createdAt,
        expiresAt: supportSession.expiresAt,
        endedAt: supportSession.endedAt,
        now: sql<Date>`now()`.mapWith((v: string) => new Date(v)),
      })
      .from(supportSession)
      .innerJoin(tenant, eq(tenant.id, supportSession.tenantId))
      .where(
        and(eq(supportSession.platformUserId, adminId), id ? eq(supportSession.id, id) : undefined),
      )
      .orderBy(desc(supportSession.createdAt), desc(supportSession.id));
    return rows.map((r) => ({
      id: r.id,
      tenantId: r.tenantId,
      tenantName: r.tenantName,
      reason: r.reason,
      createdAt: r.createdAt.toISOString(),
      expiresAt: r.expiresAt.toISOString(),
      endedAt: r.endedAt?.toISOString() ?? null,
      state: sessionState(r, r.now),
    }));
  }
}

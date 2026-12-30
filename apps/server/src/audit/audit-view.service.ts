import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { sql, type SQL } from 'drizzle-orm';
import type { AuditEventView, AuditListQuery, AuditListResponse } from '@ge/contracts';
import type { Actor } from '../auth/staff/index.js';
import type { Tx } from '../db/tx/tx-runner.js';
import { AuditWriter } from './audit.writer.js';

interface Row extends Record<string, unknown> {
  id: string;
  occurred_at: Date;
  cursor_ts: string;
  action: string;
  actor_user_id: string | null;
  actor_name: string | null;
  location_id: string | null;
  subject_type: string | null;
  subject_id: string | null;
  before_data: unknown;
  after_data: unknown;
  reason: string | null;
  request_id: string | null;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TS = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/;

const SELECT = sql`
  select e.id, e.occurred_at,
         to_char(e.occurred_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as cursor_ts,
         e.action, e.actor_user_id, m.display_name as actor_name, e.location_id,
         e.subject_type, e.subject_id, e.before_data, e.after_data, e.reason, e.request_id
    from audit_event e
    left join tenant_membership m on m.tenant_id = e.tenant_id and m.user_id = e.actor_user_id`;

function toView(r: Row): AuditEventView {
  return {
    id: r.id,
    occurredAt: new Date(r.occurred_at).toISOString(),
    action: r.action,
    actorUserId: r.actor_user_id,
    actorName: r.actor_name,
    locationId: r.location_id,
    subjectType: r.subject_type,
    subjectId: r.subject_id,
    before: r.before_data,
    after: r.after_data,
    reason: r.reason,
    requestId: r.request_id,
  };
}

const encodeCursor = (r: Row) => Buffer.from(`${r.cursor_ts}|${r.id}`).toString('base64url');

function decodeCursor(cursor: string): { ts: string; id: string } {
  const [ts, id] = Buffer.from(cursor, 'base64url').toString('utf8').split('|');
  if (!ts || !id || !TS.test(ts) || !UUID.test(id)) {
    throw new BadRequestException({ code: 'bad_cursor' });
  }
  return { ts, id };
}

/** Reads the tenant's own technical audit trail, newest first. */
@Injectable()
export class AuditViewService {
  constructor(private readonly audit: AuditWriter) {}

  async list(tx: Tx, actor: Actor, q: AuditListQuery): Promise<AuditListResponse> {
    if (!q.cursor) {
      const filters = { ...q };
      delete filters.cursor;
      await this.audit.write(tx, {
        action: 'audit.view',
        tenantId: actor.tenantId,
        actorUserId: actor.userId,
        locationId: actor.activeLocationId,
        after: filters,
      });
    }
    return this.page(tx, actor.tenantId, q);
  }

  /** The read alone, with no audit side effect: callers that audit differently (support) use it. */
  async page(tx: Tx, tenantId: string, q: AuditListQuery): Promise<AuditListResponse> {
    const where: SQL[] = [sql`e.tenant_id = ${tenantId}`];
    if (q.from) where.push(sql`e.occurred_at >= ${q.from}::timestamptz`);
    if (q.to) where.push(sql`e.occurred_at < ${q.to}::timestamptz`);
    if (q.actorId) where.push(sql`e.actor_user_id = ${q.actorId}`);
    if (q.subjectType) where.push(sql`e.subject_type = ${q.subjectType}`);
    if (q.subjectId) where.push(sql`e.subject_id = ${q.subjectId}`);
    if (q.locationId) where.push(sql`e.location_id = ${q.locationId}`);
    if (q.action) {
      if (q.action.endsWith('*')) {
        const prefix = q.action.slice(0, -1).replace(/[\\%_]/g, (c) => `\\${c}`);
        where.push(sql`e.action like ${`${prefix}%`}`);
      } else {
        where.push(sql`e.action = ${q.action}`);
      }
    }
    if (q.cursor) {
      const c = decodeCursor(q.cursor);
      where.push(sql`(e.occurred_at, e.id) < (${c.ts}::timestamptz, ${c.id}::uuid)`);
    }
    const rows = (
      await tx.execute<Row>(
        sql`${SELECT} where ${sql.join(where, sql` and `)}
            order by e.occurred_at desc, e.id desc limit ${q.limit + 1}`,
      )
    ).rows;
    const items = rows.slice(0, q.limit);
    const last = items.at(-1);
    return {
      items: items.map(toView),
      nextCursor: rows.length > q.limit && last ? encodeCursor(last) : null,
    };
  }

  async get(tx: Tx, actor: Actor, id: string): Promise<AuditEventView> {
    const rows = (
      await tx.execute<Row>(sql`${SELECT} where e.tenant_id = ${actor.tenantId} and e.id = ${id}`)
    ).rows;
    if (!rows[0]) throw new NotFoundException({ code: 'not_found' });
    return toView(rows[0]);
  }
}

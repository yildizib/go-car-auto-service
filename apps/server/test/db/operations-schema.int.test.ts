import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startPostgres, type TestPostgres } from '../support/postgres.js';

const TABLES = ['service_operation', 'operation_checklist_item', 'operation_part'];

type Key =
  `${'t' | 'm' | 'loc' | 'cust' | 'veh' | 'open' | 'closed' | 'canceled' | 'op'}${'A' | 'B'}`;

describe('operation schema', () => {
  let pgc: TestPostgres;
  let db: pg.Client;
  const ids = {} as Record<Key | 'revA' | 'userA' | 'userB', string>;

  async function asPlatform<T>(fn: () => Promise<T>): Promise<T> {
    await db.query('begin');
    try {
      await db.query('set local role ge_platform');
      const r = await fn();
      await db.query('commit');
      return r;
    } catch (e) {
      await db.query('rollback');
      throw e;
    }
  }

  async function asApp<T>(
    settings: { tenantId?: string; userId?: string; requestId?: string },
    fn: () => Promise<T>,
    commit = false,
  ): Promise<T> {
    await db.query('begin');
    try {
      await db.query(
        `select set_config('app.tenant_id', $1, true), set_config('app.user_id', $2, true), set_config('app.request_id', $3, true)`,
        [settings.tenantId ?? '', settings.userId ?? '', settings.requestId ?? ''],
      );
      const r = await fn();
      await db.query(commit ? 'commit' : 'rollback');
      return r;
    } catch (e) {
      await db.query('rollback');
      throw e;
    }
  }

  const one = async (sql: string, v: unknown[]) =>
    (await db.query<{ id: string }>(sql, v)).rows[0]!.id;

  const freeOp = (tenant: string, visit: string, member: string) =>
    db.query<{ id: string }>(
      `insert into service_operation (tenant_id, visit_id, kind, title, note, created_by_membership_id)
       values ($1,$2,'free','Brake check','Pads worn',$3) returning id`,
      [tenant, visit, member],
    );
  const maintenanceOp = (tenant: string, visit: string, revision: string, member: string) =>
    db.query<{ id: string }>(
      `insert into service_operation (tenant_id, visit_id, kind, template_revision_id, title_tr, title_en, title_es, created_by_membership_id)
       values ($1,$2,'maintenance',$3,'a','b','c',$4) returning id`,
      [tenant, visit, revision, member],
    );
  const item = (
    tenant: string,
    op: string,
    member: string,
    order: number,
    status = 'pending',
    reason: string | null = null,
  ) =>
    db.query<{ id: string }>(
      `insert into operation_checklist_item (tenant_id, operation_id, sort_order, label_tr, label_en, label_es, status, not_applicable_reason, updated_by_membership_id)
       values ($1,$2,$3,'a','b','c',$4,$5,$6) returning id`,
      [tenant, op, order, status, reason, member],
    );
  const part = (tenant: string, op: string, member: string, quantity: number) =>
    db.query<{ id: string }>(
      `insert into operation_part (tenant_id, operation_id, part_name, quantity, added_by_membership_id)
       values ($1,$2,'Filter',$3,$4) returning id`,
      [tenant, op, quantity, member],
    );

  beforeAll(async () => {
    pgc = await startPostgres();
    db = new pg.Client({ connectionString: pgc.appUrl });
    await db.connect();
    await asPlatform(async () => {
      for (const k of ['A', 'B'] as const) {
        const t = await one(`insert into tenant (name) values ($1) returning id`, [k]);
        ids[`t${k}`] = t;
        ids[`user${k}`] = await one(
          `insert into app_user (login_name, password_hash) values ($1,'x') returning id`,
          [`op-user-${k}`],
        );
        ids[`m${k}`] = await one(
          `insert into tenant_membership (tenant_id, user_id, display_name) values ($1,$2,'M') returning id`,
          [t, ids[`user${k}`]],
        );
        ids[`loc${k}`] = await one(
          `insert into location (tenant_id, name, time_zone) values ($1,'L','Europe/Istanbul') returning id`,
          [t],
        );
        ids[`cust${k}`] = await one(
          `insert into customer (tenant_id, kind, display_name, search_text) values ($1,'person','C','c') returning id`,
          [t],
        );
        ids[`veh${k}`] = await one(
          `insert into vehicle (tenant_id, plate, normalized_plate, search_text) values ($1,'34 ABC 1','34ABC1','p') returning id`,
          [t],
        );
        for (const status of ['open', 'closed', 'canceled'] as const) {
          ids[`${status}${k}`] = await one(
            `insert into service_visit (tenant_id, location_id, customer_id, vehicle_id, status, customer_name_snapshot, plate_snapshot, odometer_km, closed_at, result_summary, cancellation_reason)
             values ($1,$2,$3,$4,$5,'C','34 ABC 1',1000,
               case when $5::visit_status = 'closed' then now() end,
               case when $5::visit_status = 'closed' then 'r' end,
               case when $5::visit_status = 'canceled' then 'r' end) returning id`,
            [t, ids[`loc${k}`], ids[`cust${k}`], ids[`veh${k}`], status],
          );
        }
        ids[`op${k}`] = (await freeOp(t, ids[`open${k}`], ids[`m${k}`])).rows[0]!.id;
        await item(t, ids[`op${k}`], ids[`m${k}`], 1);
        await part(t, ids[`op${k}`], ids[`m${k}`], 1);
      }
      const tpl = await one(
        `insert into checklist_template (tenant_id, code, normalized_code) values ($1,'x','x') returning id`,
        [ids.tA],
      );
      ids.revA = await one(
        `insert into template_revision (tenant_id, template_id, revision_no, title_tr, title_en, title_es, published_at)
         values ($1,$2,1,'a','b','c',now()) returning id`,
        [ids.tA, tpl],
      );
    });
  });

  afterAll(async () => {
    await db?.end();
    await pgc?.stop();
  });

  it.each(TABLES)('%s has RLS enabled and forced', async (table) => {
    const { rows } = await db.query(
      `select relrowsecurity, relforcerowsecurity from pg_class where relname = $1`,
      [table],
    );
    expect(rows[0]).toEqual({ relrowsecurity: true, relforcerowsecurity: true });
  });

  it('app role sees only its tenant rows', async () => {
    await asApp({ tenantId: ids.tA }, async () => {
      for (const t of TABLES) {
        const { rows } = await db.query<{ tenant_id: string }>(
          `select distinct tenant_id from ${t}`,
        );
        expect(rows.length).toBeGreaterThan(0);
        expect(rows.every((r) => r.tenant_id === ids.tA)).toBe(true);
      }
    });
  });

  it('rejects a cross-tenant composite foreign key', async () => {
    await expect(asPlatform(() => freeOp(ids.tA, ids.openB, ids.mA))).rejects.toThrow(
      /foreign key/,
    );
  });

  it('enforces the operation kind rules', async () => {
    const bad = (sql: string, values: unknown[]) =>
      expect(asPlatform(() => db.query(sql, values))).rejects.toThrow(/service_operation_kind_ck/);
    await bad(
      `insert into service_operation (tenant_id, visit_id, kind, title, created_by_membership_id) values ($1,$2,'free','T',$3)`,
      [ids.tA, ids.openA, ids.mA],
    );
    await bad(
      `insert into service_operation (tenant_id, visit_id, kind, title, note, created_by_membership_id) values ($1,$2,'free','  ','n',$3)`,
      [ids.tA, ids.openA, ids.mA],
    );
    await bad(
      `insert into service_operation (tenant_id, visit_id, kind, created_by_membership_id) values ($1,$2,'maintenance',$3)`,
      [ids.tA, ids.openA, ids.mA],
    );
    await bad(
      `insert into service_operation (tenant_id, visit_id, kind, template_revision_id, title, note, created_by_membership_id) values ($1,$2,'free',$3,'T','n',$4)`,
      [ids.tA, ids.openA, ids.revA, ids.mA],
    );
    await asPlatform(() => maintenanceOp(ids.tA, ids.openA, ids.revA, ids.mA));
  });

  it('requires a reason exactly for not_applicable items', async () => {
    const bad = (status: string, reason: string | null, order: number) =>
      expect(
        asPlatform(() => item(ids.tA, ids.opA, ids.mA, order, status, reason)),
      ).rejects.toThrow(/operation_checklist_item_reason_ck/);
    await bad('not_applicable', null, 10);
    await bad('not_applicable', '   ', 11);
    await bad('done', 'because', 12);
    await asPlatform(() => item(ids.tA, ids.opA, ids.mA, 13, 'not_applicable', 'no brakes'));
  });

  it('keeps item sort order unique within an operation', async () => {
    await expect(asPlatform(() => item(ids.tA, ids.opA, ids.mA, 1))).rejects.toThrow(
      /operation_checklist_item_order_uq/,
    );
  });

  it('rejects zero and negative part quantities', async () => {
    for (const q of [0, -1]) {
      await expect(asPlatform(() => part(ids.tA, ids.opA, ids.mA, q))).rejects.toThrow(
        /operation_part_quantity_ck/,
      );
    }
  });

  it.each(['closed', 'canceled'] as const)(
    'locks operations, items and parts of a %s visit for the app role',
    async (status) => {
      // Seeded as the platform role while the visit was open, then closed.
      const { visit, op, itemId, partId } = await asPlatform(async () => {
        const visit = await one(
          `insert into service_visit (tenant_id, location_id, customer_id, vehicle_id, customer_name_snapshot, plate_snapshot, odometer_km)
           values ($1,$2,$3,$4,'C','34 ABC 1',1000) returning id`,
          [ids.tA, ids.locA, ids.custA, ids.vehA],
        );
        const op = (await freeOp(ids.tA, visit, ids.mA)).rows[0]!.id;
        const itemId = (await item(ids.tA, op, ids.mA, 1)).rows[0]!.id;
        const partId = (await part(ids.tA, op, ids.mA, 1)).rows[0]!.id;
        await db.query(
          `update service_visit set status = $2::visit_status,
             closed_at = case when $2::visit_status = 'closed' then now() end,
             result_summary = case when $2::visit_status = 'closed' then 'r' end,
             cancellation_reason = case when $2::visit_status = 'canceled' then 'r' end
           where id = $1`,
          [visit, status],
        );
        return { visit, op, itemId, partId };
      });
      await asApp({ tenantId: ids.tA }, async () => {
        const attempt = async (sql: string, values: unknown[] = []) => {
          await db.query('savepoint s');
          try {
            await db.query(sql, values);
            return null;
          } catch (e) {
            return (e as Error).message;
          } finally {
            await db.query('rollback to savepoint s');
          }
        };
        const m = /visit_not_open/;
        expect(
          await attempt(`update service_operation set note = 'x' where id = $1`, [op]),
        ).toMatch(m);
        expect(await attempt(`delete from service_operation where id = $1`, [op])).toMatch(m);
        expect(
          await attempt(`update operation_checklist_item set status = 'done' where id = $1`, [
            itemId,
          ]),
        ).toMatch(m);
        expect(
          await attempt(`delete from operation_checklist_item where id = $1`, [itemId]),
        ).toMatch(m);
        expect(
          await attempt(`update operation_part set voided_at = now() where id = $1`, [partId]),
        ).toMatch(m);
        expect(await attempt(`delete from operation_part where id = $1`, [partId])).toMatch(m);
        expect(
          (await freeOp(ids.tA, visit, ids.mA).catch((e: Error) => e.message)) as unknown,
        ).toMatch(m);
      });
    },
  );

  it('accepts the same writes while the visit is open', async () => {
    await asApp({ tenantId: ids.tA }, async () => {
      const op = (await freeOp(ids.tA, ids.openA, ids.mA)).rows[0]!.id;
      await item(ids.tA, op, ids.mA, 1);
      await part(ids.tA, op, ids.mA, 0.5);
      await db.query(`update service_operation set note = 'again' where id = $1`, [op]);
    });
  });

  it('writes audit events with the transaction actor and request id', async () => {
    const requestId = '22222222-2222-4222-8222-222222222222';
    await asApp(
      { tenantId: ids.tA, userId: ids.userA, requestId },
      () => freeOp(ids.tA, ids.openA, ids.mA),
      true,
    );
    const { rows } = await asPlatform(() =>
      db.query<{ n: number }>(
        `select count(*)::int as n from audit_event where request_id = $1 and subject_type = 'service_operation' and actor_user_id = $2 and tenant_id = $3`,
        [requestId, ids.userA, ids.tA],
      ),
    );
    expect(rows[0]!.n).toBe(1);
  });
});

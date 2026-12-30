import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startPostgres, type TestPostgres } from '../support/postgres.js';

describe('visit closure constraints', () => {
  let pgc: TestPostgres;
  let db: pg.Client;
  let tenant = '';
  let location = '';
  let customer = '';
  let vehicle = '';

  const one = async (sql: string, v: unknown[]) =>
    (await db.query<{ id: string }>(sql, v)).rows[0]!.id;

  async function asApp<T>(fn: () => Promise<T>): Promise<T> {
    await db.query('begin');
    try {
      await db.query(`select set_config('app.tenant_id', $1, true)`, [tenant]);
      const r = await fn();
      await db.query('commit');
      return r;
    } catch (e) {
      await db.query('rollback');
      throw e;
    }
  }

  const openVisit = () =>
    one(
      `insert into service_visit (tenant_id, location_id, customer_id, vehicle_id, customer_name_snapshot, plate_snapshot, odometer_km)
       values ($1,$2,$3,$4,'C','34 ABC 1',1000) returning id`,
      [tenant, location, customer, vehicle],
    );

  beforeAll(async () => {
    pgc = await startPostgres();
    db = new pg.Client({ connectionString: pgc.appUrl });
    await db.connect();
    await db.query('begin');
    await db.query('set local role ge_platform');
    tenant = await one(`insert into tenant (name) values ('T') returning id`, []);
    location = await one(
      `insert into location (tenant_id, name, time_zone) values ($1,'L','Europe/Istanbul') returning id`,
      [tenant],
    );
    customer = await one(
      `insert into customer (tenant_id, kind, display_name, search_text) values ($1,'person','C','c') returning id`,
      [tenant],
    );
    vehicle = await one(
      `insert into vehicle (tenant_id, plate, normalized_plate, search_text) values ($1,'34 ABC 1','34ABC1','p') returning id`,
      [tenant],
    );
    await db.query('commit');
  });

  afterAll(async () => {
    await db?.end();
    await pgc?.stop();
  });

  const close = (id: string, set: string) =>
    db.query(`update service_visit set ${set}, version = version + 1 where id = $1`, [id]);

  it('accepts a well-formed close and cancel', async () => {
    await asApp(async () => {
      const a = await openVisit();
      await close(a, `status='closed', closed_at=now(), result_summary='Done'`);
      const b = await openVisit();
      await close(b, `status='canceled', cancellation_reason='Customer left'`);
    });
  });

  it.each([
    ['closed without summary', `status='closed', closed_at=now()`],
    ['closed without closed_at', `status='closed', result_summary='Done'`],
    ['closed with blank summary', `status='closed', closed_at=now(), result_summary='   '`],
    [
      'closed with a cancellation reason',
      `status='closed', closed_at=now(), result_summary='Done', cancellation_reason='x'`,
    ],
    ['canceled without reason', `status='canceled'`],
    ['canceled with blank reason', `status='canceled', cancellation_reason='  '`],
    ['canceled with closed_at', `status='canceled', cancellation_reason='x', closed_at=now()`],
    ['open with closed_at', `closed_at=now()`],
    ['open with a summary', `result_summary='x'`],
  ])('rejects %s', async (_name, set) => {
    await expect(
      asApp(async () => {
        const id = await openVisit();
        await close(id, set);
      }),
    ).rejects.toThrow(/service_visit_closure_fields/);
  });

  it.each([
    ['closed', `status='closed', closed_at=now(), result_summary='Done'`],
    ['canceled', `status='canceled', cancellation_reason='x'`],
  ])('locks a %s visit against any later update', async (_name, set) => {
    await expect(
      asApp(async () => {
        const id = await openVisit();
        await close(id, set);
        await db.query(`update service_visit set odometer_km = 2000 where id = $1`, [id]);
      }),
    ).rejects.toThrow(/visit_not_open/);
  });
});

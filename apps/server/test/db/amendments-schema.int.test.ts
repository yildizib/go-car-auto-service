import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startPostgres, type TestPostgres } from '../support/postgres.js';

describe('amendments schema', () => {
  let pgc: TestPostgres;
  let db: pg.Client;
  const ids = {} as Record<
    'tA' | 'tB' | 'mA' | 'userA' | 'locA' | 'custA' | 'vehA' | 'vehB',
    string
  >;

  const one = async (sql: string, v: unknown[]) =>
    (await db.query<{ id: string }>(sql, v)).rows[0]!.id;

  async function tx<T>(
    fn: () => Promise<T>,
    opts: { role?: 'ge_platform' | 'ge_app'; tenantId?: string; amendment?: boolean } = {},
  ): Promise<T> {
    await db.query('begin');
    try {
      if (opts.role === 'ge_app') {
        await db.query(`select set_config('app.tenant_id', $1, true)`, [opts.tenantId ?? '']);
        await db.query(`select set_config('app.user_id', $1, true)`, [ids.userA]);
      } else await db.query('set local role ge_platform');
      if (opts.amendment) await db.query(`select set_config('app.amendment', 'on', true)`);
      const r = await fn();
      await db.query('commit');
      return r;
    } catch (e) {
      await db.query('rollback');
      throw e;
    }
  }

  /** A visit that is closed (or canceled) through a platform transaction. */
  const visit = (status: 'open' | 'closed' | 'canceled') =>
    tx(async () => {
      const id = await one(
        `insert into service_visit (tenant_id, location_id, customer_id, vehicle_id, customer_name_snapshot, plate_snapshot, odometer_km)
         values ($1,$2,$3,$4,'C','34 ABC 1',1000) returning id`,
        [ids.tA, ids.locA, ids.custA, ids.vehA],
      );
      if (status === 'closed')
        await db.query(
          `update service_visit set status='closed', closed_at=now(), result_summary='done' where id=$1`,
          [id],
        );
      if (status === 'canceled')
        await db.query(
          `update service_visit set status='canceled', cancellation_reason='no' where id=$1`,
          [id],
        );
      return id;
    });

  const update = (id: string, set: string, amendment: boolean) =>
    tx(() => db.query(`update service_visit set ${set} where id = $1`, [id]), { amendment });

  const amend = (over: { visit?: string | null; vehicle?: string | null; reason?: string } = {}) =>
    db.query<{ id: string }>(
      `insert into record_amendment (tenant_id, visit_id, vehicle_id, before_data, after_data, reason, actor_user_id)
       values ($1,$2,$3,'{}','{}',$4,$5) returning id`,
      [
        ids.tA,
        over.visit === undefined ? null : over.visit,
        over.vehicle === undefined ? null : over.vehicle,
        over.reason ?? 'typo',
        ids.userA,
      ],
    );

  beforeAll(async () => {
    pgc = await startPostgres();
    db = new pg.Client({ connectionString: pgc.appUrl });
    await db.connect();
    await tx(async () => {
      for (const k of ['A', 'B'] as const) {
        const t = await one(`insert into tenant (name) values ($1) returning id`, [k]);
        ids[`t${k}`] = t;
        ids[`veh${k}`] = await one(
          `insert into vehicle (tenant_id, plate, normalized_plate, search_text) values ($1,'34 ABC 1','34ABC1','p') returning id`,
          [t],
        );
        if (k === 'A') {
          ids.userA = await one(
            `insert into app_user (login_name, password_hash) values ('amend-user','x') returning id`,
            [],
          );
          ids.mA = await one(
            `insert into tenant_membership (tenant_id, user_id, display_name) values ($1,$2,'M') returning id`,
            [t, ids.userA],
          );
          ids.locA = await one(
            `insert into location (tenant_id, name, time_zone) values ($1,'L','Europe/Istanbul') returning id`,
            [t],
          );
          ids.custA = await one(
            `insert into customer (tenant_id, kind, display_name, search_text) values ($1,'person','C','c') returning id`,
            [t],
          );
        }
      }
    });
  });
  afterAll(async () => {
    await db?.end();
    await pgc?.stop();
  });

  it('record_amendment has RLS enabled and forced', async () => {
    const { rows } = await db.query(
      `select relrowsecurity, relforcerowsecurity from pg_class where relname = 'record_amendment'`,
    );
    expect(rows[0]).toEqual({ relrowsecurity: true, relforcerowsecurity: true });
  });

  it('keeps a closed visit locked without the amendment flag', async () => {
    const id = await visit('closed');
    await expect(update(id, `result_summary = 'x'`, false)).rejects.toThrow(/visit_not_open/);
  });

  it('allows only the amendable columns of a closed visit under the flag', async () => {
    const id = await visit('closed');
    await update(
      id,
      `result_summary = 'fixed', pending_items_reason = 'p', version = version + 1`,
      true,
    );
    await update(id, `odometer_km = null, odometer_unavailable_reason = 'dash broken'`, true);
    for (const set of [
      `status = 'open'`,
      `closed_at = now() + interval '1 day'`,
      `customer_id = '${ids.custA.replace(/.$/, '0')}'`,
      `plate_snapshot = 'X'`,
      `customer_name_snapshot = 'X'`,
    ])
      await expect(update(id, set, true)).rejects.toThrow(/visit_not_open|violates/);
  });

  it('never lets a canceled visit be amended, and still lets an open visit change', async () => {
    const canceled = await visit('canceled');
    await expect(update(canceled, `result_summary = 'x'`, true)).rejects.toThrow(/visit_not_open/);
    await expect(update(canceled, `odometer_km = 5`, true)).rejects.toThrow(/visit_not_open/);
    const open = await visit('open');
    await update(open, `odometer_km = 2000`, false);
  });

  it('needs exactly one subject and a non-blank reason', async () => {
    const v = await visit('closed');
    await expect(tx(() => amend({}))).rejects.toThrow(/record_amendment_subject_ck/);
    await expect(tx(() => amend({ visit: v, vehicle: ids.vehA }))).rejects.toThrow(
      /record_amendment_subject_ck/,
    );
    await expect(tx(() => amend({ visit: v, reason: '  ' }))).rejects.toThrow(
      /record_amendment_reason_ck/,
    );
    await tx(() => amend({ visit: v }));
    await tx(() => amend({ vehicle: ids.vehA }));
  });

  it('rejects a subject of another tenant', async () => {
    await expect(tx(() => amend({ vehicle: ids.vehB }))).rejects.toThrow(/foreign key/);
  });

  it('is insert-only for the app role and hidden from other tenants', async () => {
    const id = await tx(async () => (await amend({ vehicle: ids.vehA })).rows[0]!.id, {
      role: 'ge_app',
      tenantId: ids.tA,
    });
    await expect(
      tx(() => db.query(`update record_amendment set reason = 'x' where id = $1`, [id]), {
        role: 'ge_app',
        tenantId: ids.tA,
      }),
    ).rejects.toThrow(/permission denied/);
    await expect(
      tx(() => db.query(`delete from record_amendment where id = $1`, [id]), {
        role: 'ge_app',
        tenantId: ids.tA,
      }),
    ).rejects.toThrow(/permission denied/);
    const seen = await tx(
      async () => (await db.query(`select id from record_amendment where id = $1`, [id])).rowCount,
      { role: 'ge_app', tenantId: ids.tB },
    );
    expect(seen).toBe(0);
  });

  it('writes an audit row for an inserted amendment', async () => {
    const id = await tx(async () => (await amend({ vehicle: ids.vehA })).rows[0]!.id);
    const rows = await tx(
      async () =>
        (
          await db.query<{ action: string }>(
            `select action from audit_event where subject_id = $1 and subject_type = 'record_amendment'`,
            [id],
          )
        ).rows,
    );
    expect(rows).toHaveLength(1);
  });
});

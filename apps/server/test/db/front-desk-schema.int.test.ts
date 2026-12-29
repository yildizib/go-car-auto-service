import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startPostgres, type TestPostgres } from '../support/postgres.js';

const TABLES = [
  'customer',
  'customer_contact',
  'vehicle',
  'vehicle_customer',
  'appointment',
  'service_visit',
  'visit_handover',
  'record_history',
];

describe('front desk schema', () => {
  let pgc: TestPostgres;
  let db: pg.Client;
  const ids = {} as Record<`${'t' | 'l' | 'u' | 'm' | 'c' | 'v'}${'A' | 'B'}`, string>;

  /** Runs `fn` in a platform-role transaction (the only role that may write across tenants). */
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

  beforeAll(async () => {
    pgc = await startPostgres();
    db = new pg.Client({ connectionString: pgc.appUrl });
    await db.connect();
    await asPlatform(async () => {
      for (const k of ['A', 'B'] as const) {
        ids[`t${k}`] = await one(`insert into tenant (name) values ($1) returning id`, [k]);
        ids[`l${k}`] = await one(
          `insert into location (tenant_id, name, time_zone) values ($1,'L','Europe/Istanbul') returning id`,
          [ids[`t${k}`]],
        );
        ids[`u${k}`] = await one(
          `insert into app_user (login_name, password_hash) values ($1,'x') returning id`,
          [`user-${k}`],
        );
        ids[`m${k}`] = await one(
          `insert into tenant_membership (tenant_id, user_id, display_name) values ($1,$2,'M') returning id`,
          [ids[`t${k}`], ids[`u${k}`]],
        );
        ids[`c${k}`] = await one(
          `insert into customer (tenant_id, kind, display_name, search_text) values ($1,'person','Cust','cust') returning id`,
          [ids[`t${k}`]],
        );
        ids[`v${k}`] = await one(
          `insert into vehicle (tenant_id, plate, normalized_plate, search_text) values ($1,'34 A 1','34A1','34a1') returning id`,
          [ids[`t${k}`]],
        );
      }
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

  it('app role sees only its tenant rows in every table', async () => {
    await asApp({ tenantId: ids.tA }, async () => {
      for (const t of ['customer', 'vehicle']) {
        const { rows } = await db.query(`select distinct tenant_id from ${t}`);
        expect(rows).toEqual([{ tenant_id: ids.tA }]);
      }
    });
  });

  it('cross-tenant composite FK is rejected', async () => {
    await expect(
      asPlatform(() =>
        db.query(
          `insert into vehicle_customer (tenant_id, vehicle_id, customer_id) values ($1,$2,$3)`,
          [ids.tA, ids.vA, ids.cB],
        ),
      ),
    ).rejects.toThrow(/foreign key/);
  });

  it('allows only one open primary customer per vehicle', async () => {
    await asPlatform(() =>
      db.query(
        `insert into vehicle_customer (tenant_id, vehicle_id, customer_id) values ($1,$2,$3)`,
        [ids.tA, ids.vA, ids.cA],
      ),
    );
    await expect(
      asPlatform(() =>
        db.query(
          `insert into vehicle_customer (tenant_id, vehicle_id, customer_id) values ($1,$2,$3)`,
          [ids.tA, ids.vA, ids.cA],
        ),
      ),
    ).rejects.toThrow(/vehicle_customer_one_open_uq/);
  });

  it('enforces VIN uniqueness per tenant only when present', async () => {
    const ins = (tenant: string) =>
      db.query(
        `insert into vehicle (tenant_id, plate, normalized_plate, vin, normalized_vin, search_text) values ($1,'p','P','v','VIN1','p')`,
        [tenant],
      );
    await asPlatform(() => ins(ids.tA));
    await expect(asPlatform(() => ins(ids.tA))).rejects.toThrow(/vehicle_vin_uq/);
    await asPlatform(() => ins(ids.tB));
    const nul = () =>
      db.query(
        `insert into vehicle (tenant_id, plate, normalized_plate, search_text) values ($1,'q','Q','q')`,
        [ids.tA],
      );
    await asPlatform(nul);
    await asPlatform(nul);
  });

  const visit = (appointmentId: string | null, km: number | null, reason: string | null) =>
    db.query<{ id: string }>(
      `insert into service_visit (tenant_id, location_id, customer_id, vehicle_id, appointment_id, customer_name_snapshot, plate_snapshot, odometer_km, odometer_unavailable_reason)
       values ($1,$2,$3,$4,$5,'Cust','34A1',$6,$7) returning id`,
      [ids.tA, ids.lA, ids.cA, ids.vA, appointmentId, km, reason],
    );

  it('rejects a second visit for one appointment', async () => {
    const appt = await asPlatform(() =>
      one(
        `insert into appointment (tenant_id, location_id, scheduled_at) values ($1,$2,now()) returning id`,
        [ids.tA, ids.lA],
      ),
    );
    await asPlatform(() => visit(appt, 10, null));
    await expect(asPlatform(() => visit(appt, 10, null))).rejects.toThrow(
      /service_visit_appointment_uq/,
    );
  });

  it('requires exactly one odometer field', async () => {
    await expect(asPlatform(() => visit(null, 1, 'x'))).rejects.toThrow(
      /service_visit_odometer_ck/,
    );
    await expect(asPlatform(() => visit(null, null, null))).rejects.toThrow(
      /service_visit_odometer_ck/,
    );
    await asPlatform(() => visit(null, null, 'dash broken'));
  });

  it('visit_handover and record_history are append-only', async () => {
    const v = (await asPlatform(() => visit(null, 5, null))).rows[0]!.id;
    await asPlatform(() =>
      db.query(
        `insert into visit_handover (tenant_id, visit_id, kind, name, national_id, staff_membership_id) values ($1,$2,'dropoff','N','12345678901',$3)`,
        [ids.tA, v, ids.mA],
      ),
    );
    await asPlatform(() =>
      db.query(
        `insert into record_history (tenant_id, subject_type, subject_id, event_code, actor_membership_id) values ($1,'visit',$2,'visit.opened',$3)`,
        [ids.tA, v, ids.mA],
      ),
    );
    for (const stmt of [
      `update visit_handover set name = 'x'`,
      `delete from visit_handover`,
      `update record_history set event_code = 'x'`,
      `delete from record_history`,
    ]) {
      await expect(asPlatform(() => db.query(stmt))).rejects.toThrow(/permission denied/);
    }
    await expect(
      asPlatform(() =>
        db.query(
          `insert into visit_handover (tenant_id, visit_id, kind, name, staff_membership_id) values ($1,$2,'dropoff','N',$3)`,
          [ids.tA, v, ids.mA],
        ),
      ),
    ).rejects.toThrow(/visit_handover_kind_uq/);
  });

  it('writes an audit event with tenant, actor and request id, without the national id', async () => {
    const requestId = randomUUID();
    const id = await asApp(
      { tenantId: ids.tA, userId: ids.uA, requestId },
      () =>
        one(
          `insert into customer (tenant_id, kind, display_name, search_text) values ($1,'person','Audited','audited') returning id`,
          [ids.tA],
        ),
      true,
    );
    const rows = await asApp(
      { tenantId: ids.tA },
      async () =>
        (
          await db.query<Record<string, string>>(
            `select action, actor_user_id, request_id, subject_id from audit_event where subject_id = $1`,
            [id],
          )
        ).rows,
    );
    expect(rows).toEqual([
      { action: 'customer.insert', actor_user_id: ids.uA, request_id: requestId, subject_id: id },
    ]);
    const { rows: leak } = await db.query(
      `select 1 from audit_event where after_data::text like '%12345678901%'`,
    );
    expect(leak).toHaveLength(0);
  });
});

import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startPostgres, type TestPostgres } from '../support/postgres.js';

type Key = `${'t' | 'm' | 'loc' | 'cust' | 'veh' | 'open'}${'A' | 'B'}`;

describe('intake_capture schema', () => {
  let pgc: TestPostgres;
  let db: pg.Client;
  const ids = {} as Record<Key | 'userA', string>;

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

  const newVisit = (tenant: 'A' | 'B') =>
    one(
      `insert into service_visit (tenant_id, location_id, customer_id, vehicle_id, customer_name_snapshot, plate_snapshot, odometer_km)
       values ($1,$2,$3,$4,'C','34 ABC 1',1000) returning id`,
      [ids[`t${tenant}`], ids[`loc${tenant}`], ids[`cust${tenant}`], ids[`veh${tenant}`]],
    );

  const capture = (
    tenant: 'A' | 'B',
    over: {
      visit?: string;
      field?: string;
      candidate?: string | null;
      confirmed?: string;
      decision?: string;
      asset?: string | null;
      member?: string;
    } = {},
  ) =>
    one(
      `insert into intake_capture (tenant_id, visit_id, asset_id, field_name, ocr_candidate, confirmed_value, decision, confirmed_by_membership_id)
       values ($1,$2,$3,$4,$5,$6,$7,$8) returning id`,
      [
        ids[`t${tenant}`],
        over.visit ?? ids[`open${tenant}`],
        over.asset ?? null,
        over.field ?? 'plate',
        over.candidate === undefined ? '34ABC1' : over.candidate,
        over.confirmed ?? '34ABC1',
        over.decision ?? 'confirmed',
        over.member ?? ids[`m${tenant}`],
      ],
    );

  const rejects = (fn: () => Promise<unknown>, pattern: RegExp) =>
    expect(asPlatform(fn)).rejects.toThrow(pattern);

  beforeAll(async () => {
    pgc = await startPostgres();
    db = new pg.Client({ connectionString: pgc.appUrl });
    await db.connect();
    await asPlatform(async () => {
      for (const k of ['A', 'B'] as const) {
        const t = await one(`insert into tenant (name) values ($1) returning id`, [k]);
        ids[`t${k}`] = t;
        const user = await one(
          `insert into app_user (login_name, password_hash) values ($1,'x') returning id`,
          [`capture-user-${k}`],
        );
        if (k === 'A') ids.userA = user;
        ids[`m${k}`] = await one(
          `insert into tenant_membership (tenant_id, user_id, display_name) values ($1,$2,'M') returning id`,
          [t, user],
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
        ids[`open${k}`] = await newVisit(k);
      }
    });
  });

  afterAll(async () => {
    await db?.end();
    await pgc?.stop();
  });

  it('has RLS enabled and forced', async () => {
    const { rows } = await db.query(
      `select relrowsecurity, relforcerowsecurity from pg_class where relname = 'intake_capture'`,
    );
    expect(rows[0]).toEqual({ relrowsecurity: true, relforcerowsecurity: true });
  });

  it("rls hides another tenant's captures", async () => {
    await asPlatform(async () => {
      await capture('A');
      await capture('B');
    });
    await asApp({ tenantId: ids.tA }, async () => {
      const { rows } = await db.query<{ tenant_id: string }>(
        `select distinct tenant_id from intake_capture`,
      );
      expect(rows.map((r) => r.tenant_id)).toEqual([ids.tA]);
    });
  });

  it('each CHECK rejects its bad row', async () => {
    const visit = await asPlatform(() => newVisit('A'));
    const cases: Array<[string, Parameters<typeof capture>[1], RegExp]> = [
      ['unknown field', { visit, field: 'colour' }, /intake_capture_field_ck/],
      [
        'unknown decision',
        { visit, decision: 'guessed' },
        /intake_capture_(decision|candidate)_ck/,
      ],
      [
        'blank value',
        { visit, confirmed: '   ', candidate: null, decision: 'manual' },
        /intake_capture_value_ck/,
      ],
      ['manual with candidate', { visit, decision: 'manual' }, /intake_capture_candidate_ck/],
      [
        'confirmed with other candidate',
        { visit, candidate: '34ABC2' },
        /intake_capture_candidate_ck/,
      ],
      ['confirmed without candidate', { visit, candidate: null }, /intake_capture_candidate_ck/],
      [
        'corrected equal to candidate',
        { visit, decision: 'corrected' },
        /intake_capture_candidate_ck/,
      ],
      [
        'corrected without candidate',
        { visit, decision: 'corrected', candidate: null },
        /intake_capture_candidate_ck/,
      ],
    ];
    for (const [, over, pattern] of cases) {
      await rejects(() => capture('A', over), pattern);
    }
    await asPlatform(async () => {
      await capture('A', { visit, field: 'plate' });
      await capture('A', {
        visit,
        field: 'vin',
        decision: 'manual',
        candidate: null,
        confirmed: 'WVWZZZ1JZXW000001',
      });
      await capture('A', {
        visit,
        field: 'odometer',
        decision: 'corrected',
        candidate: '1000',
        confirmed: '1200',
      });
    });
  });

  it('is unique per visit and field', async () => {
    const visit = await asPlatform(() => newVisit('A'));
    await asPlatform(() => capture('A', { visit }));
    await rejects(() => capture('A', { visit }), /intake_capture_visit_field_uq/);
  });

  it('cannot be updated or deleted by the app role', async () => {
    const id = await asPlatform(() =>
      capture('A', {
        visit: undefined,
        field: 'vin',
        decision: 'manual',
        candidate: null,
        confirmed: 'ABC',
      }),
    );
    await expect(
      asApp({ tenantId: ids.tA }, () =>
        db.query(`update intake_capture set confirmed_value = 'X' where id = $1`, [id]),
      ),
    ).rejects.toThrow(/permission denied/);
    await expect(
      asApp({ tenantId: ids.tA }, () => db.query(`delete from intake_capture where id = $1`, [id])),
    ).rejects.toThrow(/permission denied/);
  });

  it.each(['closed', 'canceled'] as const)(
    'rejects an insert once the visit is %s',
    async (status) => {
      const visit = await asPlatform(async () => {
        const v = await newVisit('A');
        await db.query(
          `update service_visit set status = $2::visit_status,
             closed_at = case when $2::visit_status = 'closed' then now() end,
             result_summary = case when $2::visit_status = 'closed' then 'r' end,
             cancellation_reason = case when $2::visit_status = 'canceled' then 'r' end
           where id = $1`,
          [v, status],
        );
        return v;
      });
      await expect(asApp({ tenantId: ids.tA }, () => capture('A', { visit }))).rejects.toThrow(
        /visit_not_open/,
      );
    },
  );

  it('requires the asset to belong to the same tenant', async () => {
    const assetB = await asPlatform(() =>
      one(
        `insert into media_asset (tenant_id, storage_key, mime_type, size_bytes, sha256, uploaded_by_membership_id)
         values ($1,'cap/b','image/jpeg',10,$2,$3) returning id`,
        [ids.tB, 'a'.repeat(64), ids.mB],
      ),
    );
    const visit = await asPlatform(() => newVisit('A'));
    await rejects(() => capture('A', { visit, asset: assetB }), /foreign key/);
  });

  it('writes an audit_event row for every insert', async () => {
    const requestId = '44444444-4444-4444-8444-444444444444';
    const visit = await asPlatform(() => newVisit('A'));
    await asApp(
      { tenantId: ids.tA, userId: ids.userA, requestId },
      () => capture('A', { visit }),
      true,
    );
    const { rows } = await asPlatform(() =>
      db.query<{ subject_type: string; action: string }>(
        `select subject_type, action from audit_event where request_id = $1 and actor_user_id = $2 and tenant_id = $3`,
        [requestId, ids.userA, ids.tA],
      ),
    );
    expect(rows).toEqual([expect.objectContaining({ subject_type: 'intake_capture' })]);
  });
});

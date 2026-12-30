import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startPostgres, type TestPostgres } from '../support/postgres.js';

const SHA = 'a'.repeat(64);

type Key = `${'t' | 'm' | 'loc' | 'cust' | 'veh' | 'open' | 'op'}${'A' | 'B'}`;

describe('media schema', () => {
  let pgc: TestPostgres;
  let db: pg.Client;
  const ids = {} as Record<Key | 'userA' | 'otherOpA', string>;
  let keySeq = 0;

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

  const asset = (
    tenant: string,
    member: string,
    over: { mime?: string; size?: number; sha?: string; key?: string } = {},
  ) =>
    one(
      `insert into media_asset (tenant_id, storage_key, mime_type, size_bytes, sha256, uploaded_by_membership_id)
       values ($1,$2,$3,$4,$5,$6) returning id`,
      [
        tenant,
        over.key ?? `k/${(keySeq += 1)}`,
        over.mime ?? 'image/jpeg',
        over.size ?? 10,
        over.sha ?? SHA,
        member,
      ],
    );

  const link = (
    tenant: string,
    visit: string,
    assetId: string,
    member: string,
    purpose: string,
    operation: string | null,
  ) =>
    one(
      `insert into visit_media (tenant_id, visit_id, operation_id, asset_id, purpose, linked_by_membership_id)
       values ($1,$2,$3,$4,$5,$6) returning id`,
      [tenant, visit, operation, assetId, purpose, member],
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
          [`media-user-${k}`],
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
        ids[`open${k}`] = await one(
          `insert into service_visit (tenant_id, location_id, customer_id, vehicle_id, customer_name_snapshot, plate_snapshot, odometer_km)
           values ($1,$2,$3,$4,'C','34 ABC 1',1000) returning id`,
          [t, ids[`loc${k}`], ids[`cust${k}`], ids[`veh${k}`]],
        );
        ids[`op${k}`] = await one(
          `insert into service_operation (tenant_id, visit_id, kind, title, note, created_by_membership_id)
           values ($1,$2,'free','Brake check','Pads worn',$3) returning id`,
          [t, ids[`open${k}`], ids[`m${k}`]],
        );
      }
      const otherVisit = await one(
        `insert into service_visit (tenant_id, location_id, customer_id, vehicle_id, customer_name_snapshot, plate_snapshot, odometer_km)
         values ($1,$2,$3,$4,'C','34 ABC 1',1000) returning id`,
        [ids.tA, ids.locA, ids.custA, ids.vehA],
      );
      ids.otherOpA = await one(
        `insert into service_operation (tenant_id, visit_id, kind, title, note, created_by_membership_id)
         values ($1,$2,'free','Other','n',$3) returning id`,
        [ids.tA, otherVisit, ids.mA],
      );
    });
  });

  afterAll(async () => {
    await db?.end();
    await pgc?.stop();
  });

  it.each(['media_asset', 'visit_media'])('%s has RLS enabled and forced', async (table) => {
    const { rows } = await db.query(
      `select relrowsecurity, relforcerowsecurity from pg_class where relname = $1`,
      [table],
    );
    expect(rows[0]).toEqual({ relrowsecurity: true, relforcerowsecurity: true });
  });

  it('stores an asset with an intake link and an operation link', async () => {
    await asPlatform(async () => {
      const a = await asset(ids.tA, ids.mA);
      await link(ids.tA, ids.openA, a, ids.mA, 'intake', null);
      const b = await asset(ids.tA, ids.mA);
      await link(ids.tA, ids.openA, b, ids.mA, 'operation', ids.opA);
    });
  });

  it('ties the purpose to the operation', async () => {
    await rejects(
      async () => link(ids.tA, ids.openA, await asset(ids.tA, ids.mA), ids.mA, 'intake', ids.opA),
      /visit_media_purpose_ck/,
    );
    await rejects(
      async () =>
        link(ids.tA, ids.openA, await asset(ids.tA, ids.mA), ids.mA, 'operation', null),
      /visit_media_purpose_ck/,
    );
  });

  it('rejects an operation of another visit and cross-tenant references', async () => {
    await rejects(
      async () =>
        link(ids.tA, ids.openA, await asset(ids.tA, ids.mA), ids.mA, 'operation', ids.otherOpA),
      /visit_media_operation_visit_fk|foreign key/,
    );
    await rejects(
      async () => link(ids.tA, ids.openB, await asset(ids.tA, ids.mA), ids.mA, 'intake', null),
      /foreign key/,
    );
  });

  it('validates mime, size, hash and unique key', async () => {
    await rejects(() => asset(ids.tA, ids.mA, { mime: 'application/pdf' }), /media_asset_mime_ck/);
    await rejects(() => asset(ids.tA, ids.mA, { size: 0 }), /media_asset_size_ck/);
    await rejects(() => asset(ids.tA, ids.mA, { sha: 'zz' }), /media_asset_sha_ck/);
    await asPlatform(() => asset(ids.tA, ids.mA, { key: 'dup/1' }));
    await rejects(() => asset(ids.tA, ids.mA, { key: 'dup/1' }), /media_asset_key_uq/);
  });

  it('needs the void time and reason together', async () => {
    const id = await asPlatform(async () =>
      link(ids.tA, ids.openA, await asset(ids.tA, ids.mA), ids.mA, 'intake', null),
    );
    await rejects(
      () => db.query(`update visit_media set voided_at = now() where id = $1`, [id]),
      /visit_media_void_ck/,
    );
    await asPlatform(() =>
      db.query(
        `update visit_media set voided_at = now(), voided_by_membership_id = $2, void_reason = 'blurry' where id = $1`,
        [id, ids.mA],
      ),
    );
  });

  it('app role sees only its tenant rows', async () => {
    await asPlatform(async () => {
      await link(ids.tB, ids.openB, await asset(ids.tB, ids.mB), ids.mB, 'intake', null);
    });
    await asApp({ tenantId: ids.tA }, async () => {
      for (const t of ['media_asset', 'visit_media']) {
        const { rows } = await db.query<{ tenant_id: string }>(
          `select distinct tenant_id from ${t}`,
        );
        expect(rows.length).toBeGreaterThan(0);
        expect(rows.every((r) => r.tenant_id === ids.tA)).toBe(true);
      }
    });
  });

  it('refuses a link into another tenant for the app role', async () => {
    await expect(
      asApp({ tenantId: ids.tA }, async () =>
        link(ids.tB, ids.openB, await asset(ids.tB, ids.mB), ids.mB, 'intake', null),
      ),
    ).rejects.toThrow(/row-level security/);
  });

  it.each(['closed', 'canceled'] as const)(
    'locks links of a %s visit for the app role',
    async (status) => {
      const { visit, linkId } = await asPlatform(async () => {
        const visit = await one(
          `insert into service_visit (tenant_id, location_id, customer_id, vehicle_id, customer_name_snapshot, plate_snapshot, odometer_km)
           values ($1,$2,$3,$4,'C','34 ABC 1',1000) returning id`,
          [ids.tA, ids.locA, ids.custA, ids.vehA],
        );
        const linkId = await link(
          ids.tA,
          visit,
          await asset(ids.tA, ids.mA),
          ids.mA,
          'intake',
          null,
        );
        await db.query(
          `update service_visit set status = $2::visit_status,
             closed_at = case when $2::visit_status = 'closed' then now() end,
             result_summary = case when $2::visit_status = 'closed' then 'r' end,
             cancellation_reason = case when $2::visit_status = 'canceled' then 'r' end
           where id = $1`,
          [visit, status],
        );
        return { visit, linkId };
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
          await attempt(
            `update visit_media set voided_at = now(), voided_by_membership_id = $2, void_reason = 'x' where id = $1`,
            [linkId, ids.mA],
          ),
        ).toMatch(m);
        expect(await attempt(`delete from visit_media where id = $1`, [linkId])).toMatch(m);
        const a = await asset(ids.tA, ids.mA);
        expect(
          await attempt(
            `insert into visit_media (tenant_id, visit_id, asset_id, purpose, linked_by_membership_id) values ($1,$2,$3,'intake',$4)`,
            [ids.tA, visit, a, ids.mA],
          ),
        ).toMatch(m);
      });
    },
  );

  it('keeps assets insert-only', async () => {
    const a = await asPlatform(() => asset(ids.tA, ids.mA));
    await rejects(
      () => db.query(`update media_asset set size_bytes = 5 where id = $1`, [a]),
      /media_asset_immutable/,
    );
    await rejects(
      () => db.query(`delete from media_asset where id = $1`, [a]),
      /media_asset_immutable/,
    );
  });

  it('writes audit events for inserts', async () => {
    const requestId = '33333333-3333-4333-8333-333333333333';
    await asApp(
      { tenantId: ids.tA, userId: ids.userA, requestId },
      async () => {
        const a = await asset(ids.tA, ids.mA);
        await link(ids.tA, ids.openA, a, ids.mA, 'intake', null);
      },
      true,
    );
    const { rows } = await asPlatform(() =>
      db.query<{ subject_type: string }>(
        `select subject_type from audit_event where request_id = $1 and actor_user_id = $2 and tenant_id = $3`,
        [requestId, ids.userA, ids.tA],
      ),
    );
    expect(rows.map((r) => r.subject_type).sort()).toEqual(['media_asset', 'visit_media']);
  });
});

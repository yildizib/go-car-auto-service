import { randomUUID } from 'node:crypto';
import { PERMISSION_KEYS } from '@ge/contracts';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startPostgres, type TestPostgres } from '../support/postgres.js';

interface Seed {
  tenantA: string;
  tenantB: string;
  locationA: string;
  locationB: string;
  userId: string;
  membershipA: string;
}

/** Runs `fn` in a transaction as the platform role, which may write any tenant's rows. */
async function asPlatform<T>(client: pg.Client, fn: () => Promise<T>): Promise<T> {
  await client.query('begin');
  try {
    await client.query('set local role ge_platform');
    const result = await fn();
    await client.query('commit');
    return result;
  } catch (error) {
    await client.query('rollback');
    throw error;
  }
}

/** Runs `fn` in a transaction as ge_app with the given transaction-local settings. */
async function asApp<T>(
  client: pg.Client,
  settings: { tenantId?: string; userId?: string },
  fn: () => Promise<T>,
): Promise<T> {
  await client.query('begin');
  try {
    await client.query(
      `select set_config('app.tenant_id', $1, true), set_config('app.user_id', $2, true)`,
      [settings.tenantId ?? '', settings.userId ?? ''],
    );
    return await fn();
  } finally {
    await client.query('rollback');
  }
}

async function seed(client: pg.Client): Promise<Seed> {
  return asPlatform(client, async () => {
    const insertTenant = async (name: string) =>
      (
        await client.query<{ id: string }>(`insert into tenant (name) values ($1) returning id`, [
          name,
        ])
      ).rows[0]!.id;
    const insertLocation = async (tenantId: string, name: string, zone: string) =>
      (
        await client.query<{ id: string }>(
          `insert into location (tenant_id, name, time_zone) values ($1, $2, $3) returning id`,
          [tenantId, name, zone],
        )
      ).rows[0]!.id;
    const tenantA = await insertTenant('Tenant A');
    const tenantB = await insertTenant('Tenant B');
    const locationA = await insertLocation(tenantA, 'Kadıköy', 'Europe/Istanbul');
    const locationB = await insertLocation(tenantB, 'Madrid', 'Europe/Madrid');
    const userId = (
      await client.query<{ id: string }>(
        `insert into app_user (login_name, password_hash) values ('ayse', 'x') returning id`,
      )
    ).rows[0]!.id;
    const membershipA = (
      await client.query<{ id: string }>(
        `insert into tenant_membership (tenant_id, user_id, display_name)
         values ($1, $2, 'Ayşe') returning id`,
        [tenantA, userId],
      )
    ).rows[0]!.id;
    await client.query(
      `insert into tenant_membership (tenant_id, user_id, display_name) values ($1, $2, 'Ayşe B')`,
      [tenantB, userId],
    );
    return { tenantA, tenantB, locationA, locationB, userId, membershipA };
  });
}

describe('identity schema', () => {
  let pgc: TestPostgres;
  let app: pg.Client;
  let s: Seed;

  beforeAll(async () => {
    pgc = await startPostgres();
    app = new pg.Client({ connectionString: pgc.appUrl });
    await app.connect();
    s = await seed(app);
  });

  afterAll(async () => {
    await app?.end();
    await pgc?.stop();
  });

  it('seeds the fixed permission catalog', async () => {
    const { rows } = await app.query<{ permission_key: string }>(
      'select permission_key from permission_definition order by 1',
    );
    expect(rows).toHaveLength(31);
    expect(rows.map((r) => r.permission_key)).toEqual([...PERMISSION_KEYS].sort());
  });

  it('app role cannot change the permission catalog', async () => {
    await expect(
      app.query(`insert into permission_definition values ('x.y', 'x')`),
    ).rejects.toThrow(/permission denied/);
  });

  it('app role sees only rows of app.tenant_id', async () => {
    const rows = await asApp(
      app,
      { tenantId: s.tenantA },
      async () => (await app.query<{ tenant_id: string }>('select tenant_id from location')).rows,
    );
    expect(rows).toEqual([{ tenant_id: s.tenantA }]);
  });

  it('app role sees no tenant rows without context', async () => {
    const rows = await asApp(
      app,
      {},
      async () => (await app.query<{ n: number }>('select count(*)::int as n from location')).rows,
    );
    expect(rows).toEqual([{ n: 0 }]);
  });

  it('composite FK rejects cross-tenant membership_location', async () => {
    await expect(
      asPlatform(app, () =>
        app.query(
          `insert into membership_location (tenant_id, membership_id, location_id) values ($1, $2, $3)`,
          [s.tenantA, s.membershipA, s.locationB],
        ),
      ),
    ).rejects.toThrow(/foreign key/);
  });

  it('insert with another tenant_id is rejected by WITH CHECK', async () => {
    await expect(
      asApp(app, { tenantId: s.tenantA }, () =>
        app.query(`insert into location (tenant_id, name, time_zone) values ($1, 'x', 'UTC')`, [
          s.tenantB,
        ]),
      ),
    ).rejects.toThrow(/row-level security/);
  });

  it('only one protected admin role per tenant', async () => {
    const insertAdminRole = (name: string) =>
      app.query(
        `insert into tenant_role (tenant_id, name, protected_admin) values ($1, $2, true)`,
        [s.tenantA, name],
      );
    await asPlatform(app, () => insertAdminRole('Tenant Admin'));
    await expect(asPlatform(app, () => insertAdminRole('Second Admin'))).rejects.toThrow(/unique/);
  });

  it('user reads own memberships before tenant selection', async () => {
    const other = await asPlatform(app, async () => {
      const id = (
        await app.query<{ id: string }>(
          `insert into app_user (login_name, password_hash) values ($1, 'x') returning id`,
          [`other-${randomUUID()}`],
        )
      ).rows[0]!.id;
      await app.query(
        `insert into tenant_membership (tenant_id, user_id, display_name) values ($1, $2, 'Other')`,
        [s.tenantA, id],
      );
      return id;
    });
    const rows = await asApp(app, { userId: s.userId }, async () => ({
      memberships: (
        await app.query<{ tenant_id: string }>(
          'select tenant_id from tenant_membership order by display_name',
        )
      ).rows,
      tenants: (await app.query<{ name: string }>('select name from tenant order by name')).rows,
    }));
    expect(rows.memberships).toEqual([{ tenant_id: s.tenantA }, { tenant_id: s.tenantB }]);
    expect(rows.tenants).toEqual([{ name: 'Tenant A' }, { name: 'Tenant B' }]);
    expect(other).toBeTruthy();
  });

  it('ge_platform sees every tenant', async () => {
    const rows = await asPlatform(
      app,
      async () => (await app.query<{ n: number }>('select count(*)::int as n from tenant')).rows,
    );
    expect(rows).toEqual([{ n: 2 }]);
  });

  it('app role writes a tenant audit event but cannot update it', async () => {
    await asPlatform(app, () =>
      app.query(`insert into audit_event (tenant_id, action) values ($1, 'test.event')`, [
        s.tenantA,
      ]),
    );
    await expect(
      asApp(app, { tenantId: s.tenantA }, () => app.query(`update audit_event set action = 'x'`)),
    ).rejects.toThrow(/permission denied/);
  });

  it('app role may write a tenantless audit event but cannot read it', async () => {
    const seen = await asApp(app, {}, async () => {
      await app.query(`insert into audit_event (action) values ('auth.login.failed')`);
      return (await app.query<{ n: number }>('select count(*)::int as n from audit_event')).rows;
    });
    expect(seen).toEqual([{ n: 0 }]);
  });
});

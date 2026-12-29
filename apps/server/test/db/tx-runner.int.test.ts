import { randomUUID } from 'node:crypto';
import { drizzle } from 'drizzle-orm/node-postgres';
import { sql } from 'drizzle-orm';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { location, tenant } from '../../src/db/schema/index.js';
import { TxRunner } from '../../src/db/tx/tx-runner.js';
import { startPostgres, type TestPostgres } from '../support/postgres.js';

describe('TxRunner', () => {
  let pgc: TestPostgres;
  let pool: pg.Pool;
  let runner: TxRunner;
  let tenantA: string;
  let tenantB: string;
  const requestId = randomUUID();
  const userId = randomUUID();

  beforeAll(async () => {
    pgc = await startPostgres();
    // One connection, so every transaction reuses it: leaked settings would show up.
    pool = new pg.Pool({ connectionString: pgc.appUrl, max: 1 });
    runner = new TxRunner(drizzle(pool));
    [tenantA, tenantB] = (await runner.platform({ userId: null, requestId }, async (tx) => {
      const tenants = await tx
        .insert(tenant)
        .values([{ name: 'A' }, { name: 'B' }])
        .returning({ id: tenant.id });
      await tx.insert(location).values([
        { tenantId: tenants[0]!.id, name: 'LA', timeZone: 'Europe/Istanbul' },
        { tenantId: tenants[1]!.id, name: 'LB', timeZone: 'Europe/Madrid' },
      ]);
      return tenants.map((t) => t.id);
    })) as [string, string];
  });

  afterAll(async () => {
    await pool?.end();
    await pgc?.stop();
  });

  const countLocations = (tx: Parameters<Parameters<TxRunner['anonymous']>[1]>[0]) =>
    tx.select({ name: location.name }).from(location);

  it('tenant() scopes reads to the tenant', async () => {
    const rows = await runner.tenant({ tenantId: tenantA, userId, requestId }, countLocations);
    expect(rows).toEqual([{ name: 'LA' }]);
  });

  it('settings do not leak to the next transaction on the same pooled connection', async () => {
    await runner.tenant({ tenantId: tenantA, userId, requestId }, () => Promise.resolve());
    const rows = await runner.anonymous(requestId, async (tx) => ({
      locations: await countLocations(tx),
      tenantSetting: (
        await tx.execute<{ v: string | null }>(
          sql`select current_setting('app.tenant_id', true) as v`,
        )
      ).rows[0]!.v,
    }));
    expect(rows.locations).toEqual([]);
    expect(rows.tenantSetting === '' || rows.tenantSetting === null).toBe(true);
  });

  it('platform() sees all tenants and tenant() after it does not', async () => {
    const all = await runner.platform({ userId: null, requestId }, countLocations);
    expect(all.map((r) => r.name).sort()).toEqual(['LA', 'LB']);
    const scoped = await runner.tenant({ tenantId: tenantB, userId, requestId }, countLocations);
    expect(scoped).toEqual([{ name: 'LB' }]);
  });

  it('user() exposes only the user context', async () => {
    const rows = await runner.user(
      { userId, requestId },
      async (tx) => (await tx.execute<{ u: string }>(sql`select app_user_id() as u`)).rows,
    );
    expect(rows).toEqual([{ u: userId }]);
  });

  it('an exception rolls back the transaction', async () => {
    await expect(
      runner.platform({ userId: null, requestId }, async (tx) => {
        await tx.insert(tenant).values({ name: 'ghost' });
        throw new Error('boom');
      }),
    ).rejects.toThrow('boom');
    const names = await runner.platform({ userId: null, requestId }, (tx) =>
      tx.select({ name: tenant.name }).from(tenant),
    );
    expect(names.map((n) => n.name)).not.toContain('ghost');
  });
});

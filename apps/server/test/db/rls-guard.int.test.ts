import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startPostgres, type TestPostgres } from '../support/postgres.js';

const UNPROTECTED_TENANT_TABLES = `
  select c.relname from pg_class c
  join pg_attribute a on a.attrelid = c.oid and a.attname = 'tenant_id' and not a.attisdropped
  where c.relkind in ('r', 'p') and c.relnamespace = 'public'::regnamespace
    and not (c.relrowsecurity and c.relforcerowsecurity)
  order by 1`;

describe('RLS guard', () => {
  let pgc: TestPostgres;
  let owner: pg.Client;

  beforeAll(async () => {
    pgc = await startPostgres();
    owner = new pg.Client({ connectionString: pgc.ownerUrl });
    await owner.connect();
  });

  afterAll(async () => {
    await owner?.end();
    await pgc?.stop();
  });

  it('every tenant-scoped table has forced row-level security', async () => {
    const { rows } = await owner.query(UNPROTECTED_TENANT_TABLES);
    expect(rows).toEqual([]);
  });

  it('detects a tenant table without RLS (guard self-check)', async () => {
    await owner.query('create table guard_probe (tenant_id uuid)');
    try {
      const { rows } = await owner.query(UNPROTECTED_TENANT_TABLES);
      expect(rows).toEqual([{ relname: 'guard_probe' }]);
    } finally {
      await owner.query('drop table guard_probe');
    }
  });
});

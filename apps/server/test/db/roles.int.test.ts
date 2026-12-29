import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startPostgres, type TestPostgres } from '../support/postgres.js';

describe('database roles', () => {
  let pgc: TestPostgres;
  let app: pg.Client;

  beforeAll(async () => {
    pgc = await startPostgres();
    app = new pg.Client({ connectionString: pgc.appUrl });
    await app.connect();
  });

  afterAll(async () => {
    await app?.end();
    await pgc?.stop();
  });

  it('app role is neither superuser nor able to bypass RLS', async () => {
    const { rows } = await app.query(
      'select rolbypassrls, rolsuper from pg_roles where rolname = current_user',
    );
    expect(rows).toEqual([{ rolbypassrls: false, rolsuper: false }]);
  });

  it('app role owns no relation in public', async () => {
    const { rows } = await app.query(
      `select count(*)::int as n from pg_class c join pg_roles r on r.oid = c.relowner
       where c.relnamespace = 'public'::regnamespace and r.rolname = 'ge_app'`,
    );
    expect(rows[0]).toEqual({ n: 0 });
  });

  it('app role cannot create tables', async () => {
    await expect(app.query('create table x (id int)')).rejects.toThrow(/permission denied/);
  });
});

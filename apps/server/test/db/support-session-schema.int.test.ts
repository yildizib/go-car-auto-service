import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AuditWriter } from '../../src/audit/audit.writer.js';
import { createDb } from '../../src/db/client.js';
import { startPostgres, type TestPostgres } from '../support/postgres.js';

/** Runs one statement as the platform role (the tables are row-level secured). */
async function asPlatform(client: pg.Client, text: string, values: unknown[] = []) {
  await client.query('begin');
  try {
    await client.query('set local role ge_platform');
    const res = await client.query(text, values);
    await client.query('commit');
    return res;
  } catch (error) {
    await client.query('rollback');
    throw error;
  }
}

describe('support_session schema', () => {
  let pgx: TestPostgres;
  let client: pg.Client;
  let tenantId: string;
  let adminId: string;

  beforeAll(async () => {
    pgx = await startPostgres();
    client = new pg.Client({ connectionString: pgx.appUrl });
    await client.connect();
    tenantId = randomUUID();
    adminId = randomUUID();
    await asPlatform(
      client,
      `insert into tenant (id, name, default_locale) values ($1, 'T', 'es')`,
      [tenantId],
    );
    await asPlatform(
      client,
      `insert into app_user (id, login_name, password_hash) values ($1,'sa','x')`,
      [adminId],
    );
    await asPlatform(
      client,
      `insert into platform_admin (user_id, totp_secret_enc) values ($1, 'x')`,
      [adminId],
    );
  }, 120_000);
  afterAll(async () => {
    await client.end();
    await pgx.stop();
  });

  it('rejects ended_at before created_at', async () => {
    await expect(
      asPlatform(
        client,
        `insert into support_session (tenant_id, platform_user_id, reason, expires_at, created_at, ended_at)
         values ($1,$2,'a long enough reason', now() + interval '1 hour', now(), now() - interval '1 day')`,
        [tenantId, adminId],
      ),
    ).rejects.toThrow(/support_session_end_after_start/);
  });

  it('has the per-admin index', async () => {
    const res = await client.query(
      `select 1 from pg_indexes where indexname = 'support_session_platform_user_idx'`,
    );
    expect(res.rowCount).toBe(1);
  });

  it('stores the support session id on an audit row', async () => {
    const id = randomUUID();
    await asPlatform(
      client,
      `insert into support_session (id, tenant_id, platform_user_id, reason, expires_at)
       values ($1,$2,$3,'a long enough reason', now() + interval '1 hour')`,
      [id, tenantId, adminId],
    );
    const { db, pool } = createDb(pgx.appUrl);
    try {
      await db.transaction(async (tx) => {
        await tx.execute(sql`set local role ge_platform`);
        await new AuditWriter().write(tx, {
          action: 'support.read',
          tenantId,
          supportSessionId: id,
        });
      });
    } finally {
      await pool.end();
    }
    const rows = await asPlatform(
      client,
      `select support_session_id from audit_event where action = 'support.read'`,
    );
    expect((rows.rows[0] as { support_session_id: string | null }).support_session_id).toBe(id);
  });
});

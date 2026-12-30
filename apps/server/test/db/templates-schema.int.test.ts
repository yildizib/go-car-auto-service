import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startPostgres, type TestPostgres } from '../support/postgres.js';

const TABLES = ['checklist_template', 'template_revision', 'template_item'];

describe('template schema', () => {
  let pgc: TestPostgres;
  let db: pg.Client;
  const ids = {} as Record<`${'t' | 'u' | 'm' | 'tpl' | 'draft' | 'pub'}${'A' | 'B'}`, string>;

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

  const newTemplate = (tenant: string, code: string) =>
    db.query<{ id: string }>(
      `insert into checklist_template (tenant_id, code, normalized_code) values ($1,$2,$3) returning id`,
      [tenant, code, code.toLowerCase()],
    );
  const newRevision = (
    tenant: string,
    template: string,
    revisionNo: number,
    published: boolean,
    km: number | null = null,
  ) =>
    db.query<{ id: string }>(
      `insert into template_revision (tenant_id, template_id, revision_no, title_tr, title_en, title_es, suggest_at_km, published_at)
       values ($1,$2,$3,'t','t','t',$4, ${published ? 'now()' : 'null'}) returning id`,
      [tenant, template, revisionNo, km],
    );
  const newItem = (tenant: string, revision: string, order: number) =>
    db.query(
      `insert into template_item (tenant_id, revision_id, sort_order, label_tr, label_en, label_es) values ($1,$2,$3,'a','a','a')`,
      [tenant, revision, order],
    );

  beforeAll(async () => {
    pgc = await startPostgres();
    db = new pg.Client({ connectionString: pgc.appUrl });
    await db.connect();
    await asPlatform(async () => {
      for (const k of ['A', 'B'] as const) {
        ids[`t${k}`] = await one(`insert into tenant (name) values ($1) returning id`, [k]);
        ids[`u${k}`] = await one(
          `insert into app_user (login_name, password_hash) values ($1,'x') returning id`,
          [`tpl-user-${k}`],
        );
        ids[`m${k}`] = await one(
          `insert into tenant_membership (tenant_id, user_id, display_name) values ($1,$2,'M') returning id`,
          [ids[`t${k}`], ids[`u${k}`]],
        );
        ids[`tpl${k}`] = (await newTemplate(ids[`t${k}`], `base-${k}`)).rows[0]!.id;
        // Items can only be written while the revision is a draft, so publish afterwards.
        const rev = (await newRevision(ids[`t${k}`], ids[`tpl${k}`], 1, false)).rows[0]!.id;
        await newItem(ids[`t${k}`], rev, 1);
        await db.query(`update template_revision set published_at = now() where id = $1`, [rev]);
        ids[`pub${k}`] = rev;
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

  it('app role sees only its tenant rows', async () => {
    await asApp({ tenantId: ids.tA }, async () => {
      for (const t of TABLES) {
        const { rows } = await db.query<{ tenant_id: string }>(
          `select distinct tenant_id from ${t}`,
        );
        expect(rows.every((r) => r.tenant_id === ids.tA)).toBe(true);
      }
      const { rows } = await db.query(`select id from template_revision where id = $1`, [ids.pubB]);
      expect(rows).toEqual([]);
    });
  });

  it('rejects a cross-tenant composite foreign key', async () => {
    await expect(asPlatform(() => newRevision(ids.tA, ids.tplB, 9, false))).rejects.toThrow(
      /foreign key/,
    );
  });

  it('allows one draft per template', async () => {
    await asPlatform(() => newRevision(ids.tA, ids.tplA, 2, false));
    await expect(asPlatform(() => newRevision(ids.tA, ids.tplA, 3, false))).rejects.toThrow(
      /template_revision_one_draft_uq/,
    );
  });

  it('keeps normalized_code unique per tenant only', async () => {
    await asPlatform(() => newTemplate(ids.tA, 'dup'));
    await expect(asPlatform(() => newTemplate(ids.tA, 'DUP'))).rejects.toThrow(
      /checklist_template_code_uq/,
    );
    await asPlatform(() => newTemplate(ids.tB, 'dup'));
  });

  it('rejects a duplicate sort order and a non-positive threshold', async () => {
    const tpl = (await asPlatform(() => newTemplate(ids.tA, 'sorting'))).rows[0]!.id;
    const rev = (await asPlatform(() => newRevision(ids.tA, tpl, 1, false))).rows[0]!.id;
    await asPlatform(() => newItem(ids.tA, rev, 1));
    await expect(asPlatform(() => newItem(ids.tA, rev, 1))).rejects.toThrow(
      /template_item_order_uq/,
    );
    const tpl2 = (await asPlatform(() => newTemplate(ids.tA, 'km0'))).rows[0]!.id;
    await expect(asPlatform(() => newRevision(ids.tA, tpl2, 1, false, 0))).rejects.toThrow(
      /template_revision_km_ck/,
    );
  });

  describe('freeze trigger (as the application role)', () => {
    it('rejects updating or deleting a published revision', async () => {
      await expect(
        asApp({ tenantId: ids.tA }, () =>
          db.query(`update template_revision set title_tr = 'x' where id = $1`, [ids.pubA]),
        ),
      ).rejects.toThrow(/published/);
      await expect(
        asApp({ tenantId: ids.tA }, () =>
          db.query(`delete from template_revision where id = $1`, [ids.pubA]),
        ),
      ).rejects.toThrow(/published/);
    });

    it('rejects insert, update and delete of items under a published revision', async () => {
      await expect(
        asApp({ tenantId: ids.tA }, () => newItem(ids.tA, ids.pubA, 50)),
      ).rejects.toThrow(/published/);
      await expect(
        asApp({ tenantId: ids.tA }, () =>
          db.query(`update template_item set label_tr = 'x' where revision_id = $1`, [ids.pubA]),
        ),
      ).rejects.toThrow(/published/);
      await expect(
        asApp({ tenantId: ids.tA }, () =>
          db.query(`delete from template_item where revision_id = $1`, [ids.pubA]),
        ),
      ).rejects.toThrow(/published/);
    });

    it('lets a draft and its items change, and publishing once', async () => {
      const tpl = (await asPlatform(() => newTemplate(ids.tA, 'editable'))).rows[0]!.id;
      const rev = (await asPlatform(() => newRevision(ids.tA, tpl, 1, false))).rows[0]!.id;
      await asApp(
        { tenantId: ids.tA },
        async () => {
          await newItem(ids.tA, rev, 1);
          await db.query(`update template_item set label_tr = 'y' where revision_id = $1`, [rev]);
          await db.query(`update template_revision set title_tr = 'new' where id = $1`, [rev]);
          await db.query(`update template_revision set published_at = now() where id = $1`, [rev]);
        },
        true,
      );
      await expect(
        asApp({ tenantId: ids.tA }, () =>
          db.query(`update template_revision set title_tr = 'again' where id = $1`, [rev]),
        ),
      ).rejects.toThrow(/published/);
    });
  });

  it('writes audit events with the transaction actor and request id', async () => {
    const requestId = '11111111-1111-4111-8111-111111111111';
    await asApp(
      { tenantId: ids.tA, userId: ids.uA, requestId },
      () => newTemplate(ids.tA, 'audited'),
      true,
    );
    const { rows } = await asPlatform(() =>
      db.query<{ n: number }>(
        `select count(*)::int as n from audit_event where request_id = $1 and subject_type = 'checklist_template' and actor_user_id = $2 and tenant_id = $3`,
        [requestId, ids.uA, ids.tA],
      ),
    );
    expect(rows[0]!.n).toBe(1);
  });
});

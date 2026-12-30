import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { hashPassword } from '../../src/security/passwords.js';

/**
 * Seeds through the app connection with `SET LOCAL ROLE ge_platform`, the only path that is
 * allowed to write across tenants (the owner role is subject to forced RLS too).
 */
export class Seeder {
  private readonly pool: pg.Pool;

  constructor(appUrl: string) {
    this.pool = new pg.Pool({ connectionString: appUrl, max: 2 });
  }

  async query<T extends pg.QueryResultRow = pg.QueryResultRow>(
    text: string,
    values: unknown[] = [],
  ): Promise<T[]> {
    const client = await this.pool.connect();
    try {
      await client.query('begin');
      await client.query('set local role ge_platform');
      const result = await client.query<T>(text, values);
      await client.query('commit');
      return result.rows;
    } catch (error) {
      await client.query('rollback');
      throw error;
    } finally {
      client.release();
    }
  }

  async tenant(name: string, status = 'active'): Promise<string> {
    const id = randomUUID();
    await this.query('insert into tenant (id, name, status) values ($1, $2, $3)', [
      id,
      name,
      status,
    ]);
    return id;
  }

  async location(
    tenantId: string,
    name: string,
    opts: { status?: string; timeZone?: string } = {},
  ): Promise<string> {
    const id = randomUUID();
    await this.query(
      'insert into location (id, tenant_id, name, time_zone, status) values ($1, $2, $3, $4, $5)',
      [id, tenantId, name, opts.timeZone ?? 'Europe/Istanbul', opts.status ?? 'active'],
    );
    return id;
  }

  async user(
    loginName: string,
    password: string,
    opts: { mustChange?: boolean; tempExpiresAt?: Date | null; status?: string } = {},
  ): Promise<string> {
    const id = randomUUID();
    await this.query(
      `insert into app_user (id, login_name, password_hash, must_change_password,
                             temp_password_expires_at, status)
       values ($1, $2, $3, $4, $5, $6)`,
      [
        id,
        loginName,
        await hashPassword(password),
        opts.mustChange ?? false,
        opts.tempExpiresAt ?? null,
        opts.status ?? 'active',
      ],
    );
    return id;
  }

  async membership(
    tenantId: string,
    userId: string,
    displayName: string,
    opts: { status?: string; locationIds?: string[] } = {},
  ): Promise<string> {
    const id = randomUUID();
    await this.query(
      `insert into tenant_membership (id, tenant_id, user_id, display_name, status)
       values ($1, $2, $3, $4, $5)`,
      [id, tenantId, userId, displayName, opts.status ?? 'active'],
    );
    for (const locationId of opts.locationIds ?? []) {
      await this.query(
        'insert into membership_location (tenant_id, membership_id, location_id) values ($1, $2, $3)',
        [tenantId, id, locationId],
      );
    }
    return id;
  }

  /** Creates a role with the given permission keys and assigns it to the membership. */
  async role(
    tenantId: string,
    membershipId: string | null,
    name: string,
    permissions: string[],
    opts: { protectedAdmin?: boolean } = {},
  ): Promise<string> {
    const id = randomUUID();
    await this.query(
      'insert into tenant_role (id, tenant_id, name, protected_admin) values ($1, $2, $3, $4)',
      [id, tenantId, name, opts.protectedAdmin ?? false],
    );
    for (const key of permissions) {
      await this.query(
        'insert into role_permission (tenant_id, role_id, permission_key) values ($1, $2, $3)',
        [tenantId, id, key],
      );
    }
    if (membershipId) {
      await this.query(
        'insert into membership_role (tenant_id, membership_id, role_id) values ($1, $2, $3)',
        [tenantId, membershipId, id],
      );
    }
    return id;
  }

  async platformAdmin(userId: string): Promise<void> {
    await this.query('insert into platform_admin (user_id, totp_secret_enc) values ($1, $2)', [
      userId,
      Buffer.alloc(1),
    ]);
  }

  async template(
    tenantId: string,
    opts: { code: string; status?: 'active' | 'archived' },
  ): Promise<string> {
    const id = randomUUID();
    await this.query(
      'insert into checklist_template (id, tenant_id, code, normalized_code, status) values ($1, $2, $3, $4, $5)',
      [id, tenantId, opts.code, opts.code.toLowerCase(), opts.status ?? 'active'],
    );
    return id;
  }

  /** A draft revision (default) or, with `published`, one that is published after its items exist. */
  async templateRevision(
    tenantId: string,
    templateId: string,
    opts: {
      revisionNo?: number;
      published?: boolean;
      titles?: { tr: string; en: string; es: string };
      suggestAtKm?: number | null;
      items?: number;
    } = {},
  ): Promise<string> {
    const id = randomUUID();
    const titles = opts.titles ?? { tr: 'Bakım', en: 'Service', es: 'Servicio' };
    const client = await this.pool.connect();
    try {
      await client.query('begin');
      await client.query('set local role ge_platform');
      await client.query(
        `insert into template_revision (id, tenant_id, template_id, revision_no, title_tr, title_en, title_es, suggest_at_km)
         values ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [
          id,
          tenantId,
          templateId,
          opts.revisionNo ?? 1,
          titles.tr,
          titles.en,
          titles.es,
          opts.suggestAtKm ?? null,
        ],
      );
      for (let i = 1; i <= (opts.items ?? 1); i += 1) {
        await client.query(
          `insert into template_item (tenant_id, revision_id, sort_order, label_tr, label_en, label_es)
           values ($1, $2, $3, $4, $5, $6)`,
          [tenantId, id, i, `Madde ${i}`, `Item ${i}`, `Elemento ${i}`],
        );
      }
      if (opts.published) {
        await client.query('update template_revision set published_at = now() where id = $1', [id]);
      }
      await client.query('commit');
    } catch (error) {
      await client.query('rollback');
      throw error;
    } finally {
      client.release();
    }
    return id;
  }

  async close(): Promise<void> {
    await this.pool.end();
  }
}

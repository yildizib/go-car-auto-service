import { Inject, Injectable } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { DB } from '../db.tokens.js';
import type { Db } from '../client.js';

export type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];

export interface TenantContext {
  tenantId: string;
  userId: string;
  requestId: string;
}
export interface UserContext {
  userId: string;
  requestId: string;
}
export interface PlatformContext {
  userId: string | null;
  requestId: string;
}

interface Settings {
  tenantId?: string;
  userId?: string | null;
  requestId: string;
}

/**
 * Every database access of a request goes through one of these transactions. They set the
 * transaction-local `app.*` settings that the row-level-security policies read, so a pooled
 * connection never carries a previous request's tenant.
 */
@Injectable()
export class TxRunner {
  constructor(@Inject(DB) private readonly db: Db) {}

  /** Tenant-scoped work: RLS limits every tenant table to `tenantId`. */
  tenant<T>(ctx: TenantContext, fn: (tx: Tx) => Promise<T>): Promise<T> {
    return this.run(ctx, false, fn);
  }

  /** Signed in but no tenant chosen yet: a user reads only their own memberships. */
  user<T>(ctx: UserContext, fn: (tx: Tx) => Promise<T>): Promise<T> {
    return this.run(ctx, false, fn);
  }

  /** Platform work across tenants, through the `ge_platform` role. */
  platform<T>(ctx: PlatformContext, fn: (tx: Tx) => Promise<T>): Promise<T> {
    return this.run(ctx, true, fn);
  }

  /** Global-table lookups before anyone is identified (login, refresh). */
  anonymous<T>(requestId: string, fn: (tx: Tx) => Promise<T>): Promise<T> {
    return this.run({ requestId }, false, fn);
  }

  private run<T>(settings: Settings, asPlatform: boolean, fn: (tx: Tx) => Promise<T>): Promise<T> {
    return this.db.transaction(async (tx) => {
      await tx.execute(
        sql`select set_config('app.tenant_id', ${settings.tenantId ?? ''}, true),
                   set_config('app.user_id', ${settings.userId ?? ''}, true),
                   set_config('app.request_id', ${settings.requestId}, true)`,
      );
      if (asPlatform) await tx.execute(sql`set local role ge_platform`);
      return fn(tx);
    });
  }
}

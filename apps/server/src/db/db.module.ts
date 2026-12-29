import { Global, Inject, Module, type OnApplicationShutdown } from '@nestjs/common';
import type pg from 'pg';
import { createDb } from './client.js';
import { ENV } from '../config/config.module.js';
import type { Env } from '../config/env.js';
import { DB } from './db.tokens.js';
import { TxRunner } from './tx/tx-runner.js';

export { DB };
const POOL = Symbol('POOL');

@Global()
@Module({
  providers: [
    {
      provide: POOL,
      inject: [ENV],
      useFactory: (env: Env) => createDb(env.DATABASE_URL),
    },
    { provide: DB, inject: [POOL], useFactory: (c: ReturnType<typeof createDb>) => c.db },
    TxRunner,
  ],
  exports: [DB, POOL, TxRunner],
})
export class DbModule implements OnApplicationShutdown {
  constructor(@Inject(POOL) private readonly conn: { pool: pg.Pool }) {}

  async onApplicationShutdown(): Promise<void> {
    await this.conn.pool.end();
  }
}

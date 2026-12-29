import { Global, Inject, Module, type OnApplicationShutdown } from '@nestjs/common';
import type pg from 'pg';
import { createDb } from './client.js';
import { ENV } from '../config/config.module.js';
import type { Env } from '../config/env.js';

export const DB = Symbol('DB');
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
  ],
  exports: [DB, POOL],
})
export class DbModule implements OnApplicationShutdown {
  constructor(@Inject(POOL) private readonly conn: { pool: pg.Pool }) {}

  async onApplicationShutdown(): Promise<void> {
    await this.conn.pool.end();
  }
}

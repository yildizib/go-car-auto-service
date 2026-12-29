import { Inject, Injectable } from '@nestjs/common';
import type { HealthResponse } from '@ge/contracts';
import { sql, type SQL } from 'drizzle-orm';
import { APP_VERSION } from '../config/config.module.js';
import { DB } from '../db/db.tokens.js';

export interface DbProbe {
  execute(query: SQL): Promise<unknown>;
}

export interface HealthResult {
  httpStatus: 200 | 503;
  body: HealthResponse;
}

const PROBE_TIMEOUT_MS = 1500;

@Injectable()
export class HealthService {
  constructor(
    @Inject(DB) private readonly db: DbProbe,
    @Inject(APP_VERSION) private readonly version: string,
  ) {}

  async check(): Promise<HealthResult> {
    const up = await this.probe();
    return up
      ? { httpStatus: 200, body: { status: 'ok', db: 'up', version: this.version } }
      : { httpStatus: 503, body: { status: 'degraded', db: 'down', version: this.version } };
  }

  private async probe(): Promise<boolean> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<false>((resolve) => {
      timer = setTimeout(() => resolve(false), PROBE_TIMEOUT_MS);
    });
    const query = this.db.execute(sql`select 1`).then(
      () => true,
      () => false,
    );
    try {
      return await Promise.race([query, timeout]);
    } finally {
      clearTimeout(timer);
    }
  }
}

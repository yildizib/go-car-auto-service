import { afterEach, describe, expect, it, vi } from 'vitest';
import { HealthService, type DbProbe } from './health.service.js';

const probe = (impl: () => Promise<unknown>): DbProbe => ({ execute: impl });

describe('HealthService', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('reports ok when the database answers', async () => {
    const service = new HealthService(
      probe(() => Promise.resolve([])),
      '1.2.3',
    );
    await expect(service.check()).resolves.toEqual({
      httpStatus: 200,
      body: { status: 'ok', db: 'up', version: '1.2.3' },
    });
  });

  it('reports 503 when the database rejects', async () => {
    const service = new HealthService(
      probe(() => Promise.reject(new Error('down'))),
      '1.2.3',
    );
    await expect(service.check()).resolves.toEqual({
      httpStatus: 503,
      body: { status: 'degraded', db: 'down', version: '1.2.3' },
    });
  });

  it('reports 503 within 2s when the database hangs', async () => {
    vi.useFakeTimers();
    const service = new HealthService(
      probe(() => new Promise(() => {})),
      '1.2.3',
    );
    const result = service.check();
    await vi.advanceTimersByTimeAsync(2000);
    await expect(result).resolves.toMatchObject({ httpStatus: 503, body: { db: 'down' } });
  });
});

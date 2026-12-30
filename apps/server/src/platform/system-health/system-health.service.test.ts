import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { SystemHealthService } from './system-health.service.js';

const NOW = new Date('2027-01-10T12:00:00.000Z');
const hoursAgo = (h: number) => new Date(NOW.getTime() - h * 3_600_000).toISOString();

function status(generatedAt: string, lastOkAt: string) {
  return {
    generatedAt,
    dump: { lastOkAt, lastFile: '/backup/daily/ge-1.sql.gz', bytes: 2048, lastError: null },
    offsite: { enabled: true, lastOkAt, lastError: null },
    disk: {
      backupFreeBytes: 50,
      backupTotalBytes: 100,
      mediaFreeBytes: 25,
      mediaTotalBytes: 100,
      dataFreeBytes: 0,
      dataTotalBytes: 0,
    },
  };
}

describe('SystemHealthService', () => {
  let dir: string;
  let service: SystemHealthService;
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'ge-health-'));
    service = new SystemHealthService(dir);
  });
  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });
  const alertFile = (state: string, since: string) =>
    `state=${state}\nsince=${since}\nsentState=${state}\n`;
  const put = (name: string, body: unknown) =>
    writeFile(join(dir, name), typeof body === 'string' ? body : JSON.stringify(body));

  it('reports unknown when there is no status file', async () => {
    const out = await service.read(NOW);
    expect(out.state).toBe('unknown');
    expect(out.dump.lastOkAt).toBeNull();
  });

  it('reports unknown for malformed JSON', async () => {
    await put('.status.json', '{not json');
    expect((await service.read(NOW)).state).toBe('unknown');
  });

  it('takes the state from the alert file and computes ages', async () => {
    await put('.status.json', status(hoursAgo(1), hoursAgo(3)));
    await put('.alert-state', alertFile('ok', hoursAgo(10)));
    const out = await service.read(NOW);
    expect(out.state).toBe('ok');
    expect(out.since).toBe(hoursAgo(10));
    expect(out.dump.ageHours).toBeCloseTo(3, 1);
    expect(out.dump.bytes).toBe(2048);
    expect(out.disk.backup).toEqual({ freeBytes: 50, totalBytes: 100, freePercent: 50 });
    expect(out.disk.media.freePercent).toBe(25);
    expect(out.disk.data).toEqual({ freeBytes: 0, totalBytes: 0, freePercent: 0 });
  });

  it('reports unknown when the alert file is missing', async () => {
    await put('.status.json', status(hoursAgo(1), hoursAgo(3)));
    expect((await service.read(NOW)).state).toBe('unknown');
  });

  it('reports stale when the status file is older than 36 hours', async () => {
    await put('.status.json', status(hoursAgo(40), hoursAgo(41)));
    await put('.alert-state', alertFile('ok', hoursAgo(50)));
    expect((await service.read(NOW)).state).toBe('stale');
  });

  it('clamps a future timestamp to an age of 0', async () => {
    await put('.status.json', status(hoursAgo(1), hoursAgo(-5)));
    await put('.alert-state', alertFile('ok', hoursAgo(2)));
    expect((await service.read(NOW)).dump.ageHours).toBe(0);
  });

  it('never leaks a path from the status file', async () => {
    const s = status(hoursAgo(1), hoursAgo(2));
    s.offsite.lastError = 'failed' as never;
    await put('.status.json', s);
    await put('.alert-state', alertFile('dump_failed', hoursAgo(2)));
    const text = JSON.stringify(await service.read(NOW));
    expect(text).not.toContain('/backup');
    expect(text).not.toContain(dir);
  });
});

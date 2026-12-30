import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Inject, Injectable } from '@nestjs/common';
import type { DiskMeter, SystemHealth, SystemHealthState } from '@ge/contracts';
import { ENV } from '../../config/config.module.js';
import type { Env } from '../../config/env.js';

const STALE_AFTER_HOURS = 36;
const STATES = new Set<string>([
  'ok',
  'dump_failed',
  'dump_stale',
  'offsite_failed',
  'offsite_stale',
  'disk_low',
]);
const EMPTY_METER: DiskMeter = { freeBytes: 0, totalBytes: 0, freePercent: 0 };

type Json = Record<string, unknown>;

const obj = (v: unknown): Json =>
  v && typeof v === 'object' && !Array.isArray(v) ? (v as Json) : {};
const str = (v: unknown): string | null =>
  typeof v === 'string' && !Number.isNaN(Date.parse(v)) ? v : null;
const count = (v: unknown): number | null =>
  typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.floor(v) : null;

async function readJson(path: string): Promise<Json | null> {
  try {
    const parsed: unknown = JSON.parse(await readFile(path, 'utf8'));
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Json) : null;
  } catch {
    return null;
  }
}

/** `.alert-state` is written by ge-watch as `key=value` lines. */
async function readPairs(path: string): Promise<Json | null> {
  try {
    const out: Json = {};
    for (const line of (await readFile(path, 'utf8')).split('\n')) {
      const at = line.indexOf('=');
      if (at > 0) out[line.slice(0, at)] = line.slice(at + 1).trim();
    }
    return out;
  } catch {
    return null;
  }
}

function ageHours(at: string | null, now: Date): number | null {
  if (!at) return null;
  return Math.max(0, (now.getTime() - Date.parse(at)) / 3_600_000);
}

function meter(free: unknown, total: unknown): DiskMeter {
  const freeBytes = count(free);
  const totalBytes = count(total);
  if (freeBytes === null || totalBytes === null || totalBytes === 0) return EMPTY_METER;
  const clamped = Math.min(freeBytes, totalBytes);
  return {
    freeBytes: clamped,
    totalBytes,
    freePercent: Math.round((clamped / totalBytes) * 1000) / 10,
  };
}

/** Reads the files the backup jobs write; never touches the database or returns a path. */
@Injectable()
export class SystemHealthService {
  private readonly dir: string;

  constructor(@Inject(ENV) env: Env | string) {
    this.dir = typeof env === 'string' ? env : env.STATUS_DIR;
  }

  async read(now: Date): Promise<SystemHealth> {
    const status = await readJson(join(this.dir, '.status.json'));
    const alert = await readPairs(join(this.dir, '.alert-state'));
    const dump = obj(status?.dump);
    const offsite = obj(status?.offsite);
    const disk = obj(status?.disk);
    const generatedAt = str(status?.generatedAt);
    const dumpOk = str(dump.lastOkAt);
    const offsiteOk = str(offsite.lastOkAt);
    const offsiteError = typeof offsite.lastError === 'string' ? offsite.lastError : null;

    let state: SystemHealthState = 'unknown';
    if (status && generatedAt) {
      const age = ageHours(generatedAt, now) ?? 0;
      const alertState = typeof alert?.state === 'string' ? alert.state : '';
      if (age > STALE_AFTER_HOURS) state = 'stale';
      else if (STATES.has(alertState)) state = alertState as SystemHealthState;
    }

    return {
      state,
      since: str(alert?.since),
      generatedAt,
      dump: { lastOkAt: dumpOk, ageHours: ageHours(dumpOk, now), bytes: count(dump.bytes) },
      offsite: {
        enabled: offsite.enabled === true,
        lastOkAt: offsiteOk,
        ageHours: ageHours(offsiteOk, now),
        lastError: offsiteError,
      },
      disk: {
        backup: meter(disk.backupFreeBytes, disk.backupTotalBytes),
        media: meter(disk.mediaFreeBytes, disk.mediaTotalBytes),
        data: meter(disk.dataFreeBytes, disk.dataTotalBytes),
      },
    };
  }
}

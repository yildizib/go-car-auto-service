import { z } from 'zod';

export const SystemHealthStateSchema = z
  .enum([
    'ok',
    'dump_failed',
    'dump_stale',
    'offsite_failed',
    'offsite_stale',
    'disk_low',
    'unknown',
    'stale',
  ])
  .meta({ id: 'SystemHealthState' });
export type SystemHealthState = z.infer<typeof SystemHealthStateSchema>;

export const DiskMeterSchema = z
  .object({
    freeBytes: z.number().int().min(0),
    totalBytes: z.number().int().min(0),
    freePercent: z.number().min(0).max(100),
  })
  .meta({ id: 'DiskMeter' });
export type DiskMeter = z.infer<typeof DiskMeterSchema>;

/** What the backup jobs report, with no file names or paths. */
export const SystemHealthSchema = z
  .object({
    state: SystemHealthStateSchema,
    since: z.string().nullable(),
    generatedAt: z.string().nullable(),
    dump: z.object({
      lastOkAt: z.string().nullable(),
      ageHours: z.number().min(0).nullable(),
      bytes: z.number().int().min(0).nullable(),
    }),
    offsite: z.object({
      enabled: z.boolean(),
      lastOkAt: z.string().nullable(),
      ageHours: z.number().min(0).nullable(),
      lastError: z.string().nullable(),
    }),
    disk: z.object({ backup: DiskMeterSchema, media: DiskMeterSchema, data: DiskMeterSchema }),
  })
  .meta({ id: 'SystemHealth' });
export type SystemHealth = z.infer<typeof SystemHealthSchema>;

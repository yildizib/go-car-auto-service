/** Offset of `zone` from UTC at the given instant, in milliseconds (east is positive). */
function zoneOffsetMs(instant: number, zone: string): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: zone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(new Date(instant));
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  const wall = Date.UTC(
    get('year'),
    get('month') - 1,
    get('day'),
    get('hour'),
    get('minute'),
    get('second'),
  );
  return wall - Math.floor(instant / 1000) * 1000;
}

const DAY_MS = 86_400_000;

function deviceZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone;
}

/**
 * Converts a wall-clock date and time in `zone` (default: the device zone) to a UTC ISO instant.
 * A time inside a spring-forward gap resolves to the same wall time read with the offset in
 * force before the gap (so it lands just after the gap); a repeated fall-back time resolves to
 * its first occurrence. The result is always deterministic.
 */
export function localDateTimeToUtc(
  date: string,
  time: string,
  zone: string = deviceZone(),
): string {
  const naive = Date.parse(`${date}T${time}:00.000Z`);
  if (Number.isNaN(naive)) throw new RangeError(`Invalid local date/time: ${date} ${time}`);
  const before = zoneOffsetMs(naive - DAY_MS, zone);
  const after = zoneOffsetMs(naive + DAY_MS, zone);
  const valid = [before, after]
    .map((offset) => naive - offset)
    .filter((candidate, i, all) => all.indexOf(candidate) === i)
    .filter((candidate) => candidate + zoneOffsetMs(candidate, zone) === naive);
  const instant = valid.length > 0 ? Math.min(...valid) : naive - before;
  return new Date(instant).toISOString();
}

function nextDate(date: string): string {
  const d = new Date(`${date}T00:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

/** The half-open UTC range `[from, to)` covering the local calendar day `date` in `zone`. */
export function localDayRangeUtc(
  date: string,
  zone: string = deviceZone(),
): { from: string; to: string } {
  return {
    from: localDateTimeToUtc(date, '00:00', zone),
    to: localDateTimeToUtc(nextDate(date), '00:00', zone),
  };
}

/** Formats a UTC instant in the device's local time for display. */
export function formatInstant(iso: string, locale?: string): string {
  return new Date(iso).toLocaleString(locale, { dateStyle: 'medium', timeStyle: 'short' });
}

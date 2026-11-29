/** Validate an offset-bearing ISO instant and retain up to six fractional digits. */
export function auditInstant(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const m =
    /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(\.\d{1,6})?(Z|[+-]\d{2}:\d{2})$/.exec(
      value,
    );
  if (!m) return null;
  const [, ys, ms, ds, hs, mins, ss, fraction, offset] = m;
  const [year, month, day, hour, minute, second] = [
    ys,
    ms,
    ds,
    hs,
    mins,
    ss,
  ].map(Number);
  const date = new Date(0);
  date.setUTCFullYear(year, month - 1, day);
  date.setUTCHours(hour, minute, second, 0);
  if (
    year === 0 ||
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day ||
    date.getUTCHours() !== hour ||
    date.getUTCMinutes() !== minute ||
    date.getUTCSeconds() !== second
  )
    return null;
  let offsetMinutes = 0;
  if (offset !== "Z") {
    const hours = Number(offset.slice(1, 3));
    const minutes = Number(offset.slice(4));
    if (hours > 14 || minutes > 59 || (hours === 14 && minutes !== 0))
      return null;
    offsetMinutes = (hours * 60 + minutes) * (offset[0] === "+" ? 1 : -1);
  }
  const utc = new Date(date.getTime() - offsetMinutes * 60000);
  if (utc.getUTCFullYear() < 1 || utc.getUTCFullYear() > 9999) return null;
  return utc
    .toISOString()
    .replace(".000Z", `.${(fraction ?? ".0").slice(1).padEnd(6, "0")}Z`);
}

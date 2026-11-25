import { BadRequestException, ConflictException } from "@nestjs/common";

const maxId = 9223372036854775807n;
export function decimalId(value: unknown): string {
  if (
    typeof value !== "string" ||
    !/^[1-9][0-9]*$/.test(value) ||
    value.length > 19 ||
    BigInt(value) > maxId
  )
    throw new BadRequestException("Invalid identifier");
  return value;
}
// Accept only native bigint or the canonical string produced by PostgreSQL.
export function serializeId(value: unknown): string {
  if (typeof value === "bigint") return decimalId(value.toString());
  return decimalId(value);
}
export function appointmentInstant(value: unknown): string {
  if (typeof value !== "string")
    throw new BadRequestException("Invalid appointment time");
  const match =
    /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(\.\d{1,6})?(Z|[+-]\d{2}:\d{2})$/.exec(
      value,
    );
  if (!match) throw new BadRequestException("Invalid appointment time");
  const [, ys, mos, ds, hs, mis, ss, fraction, offset] = match;
  const [year, month, day, hour, minute, second] = [
    ys,
    mos,
    ds,
    hs,
    mis,
    ss,
  ].map(Number);
  const digits = (fraction ?? ".000").slice(1).padEnd(3, "0");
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
    throw new BadRequestException("Invalid appointment time");
  let offsetMinutes = 0;
  if (offset !== "Z") {
    const hours = Number(offset.slice(1, 3)),
      minutes = Number(offset.slice(4));
    if (hours > 14 || minutes > 59 || (hours === 14 && minutes !== 0))
      throw new BadRequestException("Invalid appointment time");
    offsetMinutes = (hours * 60 + minutes) * (offset[0] === "+" ? 1 : -1);
  }
  const result = new Date(date.getTime() - offsetMinutes * 60000);
  if (result.getUTCFullYear() < 1 || result.getUTCFullYear() > 9999)
    throw new BadRequestException("Invalid appointment time");
  return result.toISOString().replace(".000Z", `.${digits}Z`);
}
export function utcInstant(value: Date | string): string {
  if (typeof value === "string") return appointmentInstant(value);
  if (
    !(value instanceof Date) ||
    Number.isNaN(value.getTime()) ||
    value.getUTCFullYear() < 1 ||
    value.getUTCFullYear() > 9999
  )
    throw new Error("Invalid UTC instant");
  return value.toISOString();
}
export function pagination(
  limit: unknown,
  offset: unknown,
): { limit: number; offset: number } {
  function integer(value: unknown, fallback: number, max: number): number {
    if (value === undefined) return fallback;
    if (
      typeof value !== "string" ||
      !/^(0|[1-9][0-9]*)$/.test(value) ||
      value.length > 9
    )
      throw new BadRequestException("Invalid pagination");
    const number = Number(value);
    if (number > max) throw new BadRequestException("Invalid pagination");
    return number;
  }
  const parsedLimit = integer(limit, 25, 100);
  if (parsedLimit === 0) throw new BadRequestException("Invalid pagination");
  return { limit: parsedLimit, offset: integer(offset, 0, 1000000) };
}
export function requireVersion(expected: unknown, actual: string): void {
  if (decimalId(expected) !== decimalId(actual))
    throw new ConflictException("Version conflict");
}

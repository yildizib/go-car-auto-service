import { describe, expect, it } from 'vitest';
import { localDateTimeToUtc, localDayRangeUtc } from './local-time.js';

const hours = (r: { from: string; to: string }) =>
  (Date.parse(r.to) - Date.parse(r.from)) / 3_600_000;

describe('localDateTimeToUtc', () => {
  it.each([
    ['2027-06-01', '12:00', 'Europe/Istanbul', '2027-06-01T09:00:00.000Z'],
    ['2027-01-15', '09:30', 'Europe/Madrid', '2027-01-15T08:30:00.000Z'],
    ['2027-07-15', '09:30', 'Europe/Madrid', '2027-07-15T07:30:00.000Z'],
    ['2027-07-15', '09:30', 'America/New_York', '2027-07-15T13:30:00.000Z'],
    ['2027-01-15', '00:00', 'America/New_York', '2027-01-15T05:00:00.000Z'],
    ['2027-12-31', '23:59', 'UTC', '2027-12-31T23:59:00.000Z'],
  ])('%s %s in %s is %s', (date, time, zone, expected) => {
    expect(localDateTimeToUtc(date, time, zone)).toBe(expected);
  });

  it.each([
    ['spring-forward gap, Madrid 02:30', '2027-03-28', '02:30', 'Europe/Madrid'],
    ['spring-forward gap, New York 02:30', '2027-03-14', '02:30', 'America/New_York'],
    ['fall-back repeated hour, Madrid 02:30', '2027-10-31', '02:30', 'Europe/Madrid'],
    ['fall-back repeated hour, New York 01:30', '2027-11-07', '01:30', 'America/New_York'],
  ])('%s gives a valid, deterministic instant', (_name, date, time, zone) => {
    const first = localDateTimeToUtc(date, time, zone);
    expect(first).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
    expect(Number.isNaN(Date.parse(first))).toBe(false);
    expect(localDateTimeToUtc(date, time, zone)).toBe(first);
  });

  it.each([
    [
      'gap resolves after the gap, Madrid',
      '2027-03-28',
      '02:30',
      'Europe/Madrid',
      ['2027-03-28T01:30:00.000Z'],
    ],
    [
      'gap resolves after the gap, New York',
      '2027-03-14',
      '02:30',
      'America/New_York',
      ['2027-03-14T07:30:00.000Z'],
    ],
    [
      'repeated hour is one of its two instants, Madrid',
      '2027-10-31',
      '02:30',
      'Europe/Madrid',
      ['2027-10-31T00:30:00.000Z', '2027-10-31T01:30:00.000Z'],
    ],
    [
      'repeated hour is one of its two instants, New York',
      '2027-11-07',
      '01:30',
      'America/New_York',
      ['2027-11-07T05:30:00.000Z', '2027-11-07T06:30:00.000Z'],
    ],
  ])('%s', (_name, date, time, zone, allowed) => {
    expect(allowed).toContain(localDateTimeToUtc(date, time, zone));
  });

  it('the repeated hour is ordered: 01:30 is not after 03:30 of the same day', () => {
    const a = localDateTimeToUtc('2027-11-07', '01:30', 'America/New_York');
    const b = localDateTimeToUtc('2027-11-07', '03:30', 'America/New_York');
    expect(Date.parse(a)).toBeLessThan(Date.parse(b));
  });

  it('defaults to the device zone', () => {
    const got = localDateTimeToUtc('2027-06-01', '12:00');
    expect(got).toBe(new Date(2027, 5, 1, 12, 0).toISOString());
  });
});

describe('localDayRangeUtc', () => {
  it.each([
    ['normal day, Istanbul', '2027-06-01', 'Europe/Istanbul', 24],
    ['normal day, Madrid', '2027-05-10', 'Europe/Madrid', 24],
    ['spring forward, Madrid', '2027-03-28', 'Europe/Madrid', 23],
    ['fall back, Madrid', '2027-10-31', 'Europe/Madrid', 25],
    ['spring forward, New York', '2027-03-14', 'America/New_York', 23],
    ['fall back, New York', '2027-11-07', 'America/New_York', 25],
  ])('%s is %i hours long', (_name, date, zone, length) => {
    expect(hours(localDayRangeUtc(date, zone))).toBe(length);
  });

  it('is half open: the end of a day is the start of the next, also across month and year ends', () => {
    for (const [day, next] of [
      ['2027-03-27', '2027-03-28'],
      ['2027-03-28', '2027-03-29'],
      ['2027-10-30', '2027-10-31'],
      ['2027-10-31', '2027-11-01'],
      ['2027-12-31', '2028-01-01'],
      ['2028-02-28', '2028-02-29'],
    ] as const) {
      expect(localDayRangeUtc(day, 'Europe/Madrid').to).toBe(
        localDayRangeUtc(next, 'Europe/Madrid').from,
      );
    }
  });

  it('starts at local midnight', () => {
    expect(localDayRangeUtc('2027-06-01', 'Europe/Istanbul').from).toBe('2027-05-31T21:00:00.000Z');
  });
});

import { useListAppointments } from '@ge/api-client';
import { localDayRangeUtc } from '../../time/local-time.js';

/** Today's date on this device, as YYYY-MM-DD. */
export function todayLocal(now: Date = new Date()): string {
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${now.getFullYear()}-${month}-${day}`;
}

/** The device's IANA time zone, shown next to every time field. */
export function deviceTimeZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone;
}

/** Appointments of one location on one device-local day (half-open UTC range). */
export function useDayAppointments(locationId: string, date: string) {
  const { from, to } = localDayRangeUtc(date);
  return useListAppointments({ locationId, from, to });
}

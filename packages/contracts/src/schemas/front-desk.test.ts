import { describe, expect, it } from 'vitest';
import { CreateAppointmentRequestSchema, ListAppointmentsQuerySchema } from './appointments.js';
import { CreateCustomerRequestSchema } from './customers.js';
import { OpenVisitRequestSchema } from './visits.js';

const id = '3fba8e6f-8b44-48c0-bade-65d99abe2f30';
const dropoff = { name: 'Ali', phone: '0532 111 22 33' };

describe('front desk contracts', () => {
  it('requires scheduledAt to be a UTC instant with Z', () => {
    const ok = CreateAppointmentRequestSchema.safeParse({ scheduledAt: '2027-03-28T01:30:00Z' });
    expect(ok.success).toBe(true);
    expect(
      CreateAppointmentRequestSchema.safeParse({ scheduledAt: '2027-03-28T04:30:00+03:00' })
        .success,
    ).toBe(false);
    expect(
      CreateAppointmentRequestSchema.safeParse({ scheduledAt: '2027-03-28T04:30:00' }).success,
    ).toBe(false);
  });

  it('accepts a 31 day range and rejects 32 days or an empty range', () => {
    const q = (from: string, to: string) =>
      ListAppointmentsQuerySchema.safeParse({ locationId: id, from, to }).success;
    expect(q('2027-01-01T00:00:00Z', '2027-02-01T00:00:00Z')).toBe(true);
    expect(q('2027-01-01T00:00:00Z', '2027-02-02T00:00:00Z')).toBe(false);
    expect(q('2027-01-01T00:00:00Z', '2027-01-01T00:00:00Z')).toBe(false);
  });

  it('requires exactly one odometer field', () => {
    const base = { customerId: id, vehicleId: id, dropoff };
    const p = (extra: object) => OpenVisitRequestSchema.safeParse({ ...base, ...extra }).success;
    expect(p({ odometerKm: 1000 })).toBe(true);
    expect(p({ odometerUnavailableReason: 'dashboard broken' })).toBe(true);
    expect(p({ odometerKm: 1, odometerUnavailableReason: 'x' })).toBe(false);
    expect(p({})).toBe(false);
  });

  it('requires a primary contact for organizations only', () => {
    const p = (v: object) => CreateCustomerRequestSchema.safeParse(v).success;
    expect(p({ kind: 'person', displayName: 'Ali' })).toBe(true);
    expect(p({ kind: 'organization', displayName: 'Acme' })).toBe(false);
    expect(
      p({
        kind: 'organization',
        displayName: 'Acme',
        contacts: [{ name: 'Ayse', isPrimary: true }],
      }),
    ).toBe(true);
  });
});

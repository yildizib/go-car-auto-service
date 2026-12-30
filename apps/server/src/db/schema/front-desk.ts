import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  check,
  foreignKey,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { entityStatus, location, tenant, tenantMembership } from './identity.js';

const timestamptz = (name: string) => timestamp(name, { withTimezone: true, mode: 'date' });
const createdAt = () => timestamptz('created_at').notNull().defaultNow();
const updatedAt = () => timestamptz('updated_at').notNull().defaultNow();
const version = () => bigint('version', { mode: 'number' }).notNull().default(1);
const tenantId = () =>
  uuid('tenant_id')
    .notNull()
    .references(() => tenant.id);

export const customerKind = pgEnum('customer_kind', ['person', 'organization']);
export const appointmentStatus = pgEnum('appointment_status', [
  'scheduled',
  'canceled',
  'converted',
]);
export const visitStatus = pgEnum('visit_status', ['open', 'closed', 'canceled']);
export const handoverKind = pgEnum('handover_kind', ['dropoff', 'pickup']);

// All tables below are tenant-scoped: forced RLS and the audit trigger live in
// 0004_front_desk_rls_audit.sql.

export const customer = pgTable(
  'customer',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: tenantId(),
    kind: customerKind('kind').notNull(),
    displayName: text('display_name').notNull(),
    status: entityStatus('status').notNull().default('active'),
    /** Derived by the server with foldSearch(); never client input. */
    searchText: text('search_text').notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    version: version(),
  },
  (t) => [unique('customer_tenant_id_uq').on(t.tenantId, t.id)],
);

export const customerContact = pgTable(
  'customer_contact',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: tenantId(),
    customerId: uuid('customer_id').notNull(),
    name: text('name').notNull(),
    phone: text('phone'),
    phoneDigits: text('phone_digits'),
    email: text('email'),
    isPrimary: boolean('is_primary').notNull().default(false),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    version: version(),
  },
  (t) => [
    unique('customer_contact_tenant_id_uq').on(t.tenantId, t.id),
    foreignKey({
      columns: [t.tenantId, t.customerId],
      foreignColumns: [customer.tenantId, customer.id],
    }),
    uniqueIndex('customer_contact_one_primary_uq')
      .on(t.customerId)
      .where(sql`${t.isPrimary}`),
    index('customer_contact_phone_idx').on(t.tenantId, t.phoneDigits),
  ],
);

export const vehicle = pgTable(
  'vehicle',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: tenantId(),
    plate: text('plate').notNull(),
    normalizedPlate: text('normalized_plate').notNull(),
    vin: text('vin'),
    normalizedVin: text('normalized_vin'),
    make: text('make'),
    model: text('model'),
    year: integer('year'),
    status: entityStatus('status').notNull().default('active'),
    searchText: text('search_text').notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    version: version(),
  },
  (t) => [
    unique('vehicle_tenant_id_uq').on(t.tenantId, t.id),
    uniqueIndex('vehicle_vin_uq')
      .on(t.tenantId, t.normalizedVin)
      .where(sql`${t.normalizedVin} is not null`),
    index('vehicle_plate_idx').on(t.tenantId, t.normalizedPlate),
  ],
);

export const vehicleCustomer = pgTable(
  'vehicle_customer',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: tenantId(),
    vehicleId: uuid('vehicle_id').notNull(),
    customerId: uuid('customer_id').notNull(),
    validFrom: timestamptz('valid_from').notNull().defaultNow(),
    validTo: timestamptz('valid_to'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    version: version(),
  },
  (t) => [
    unique('vehicle_customer_tenant_id_uq').on(t.tenantId, t.id),
    foreignKey({
      columns: [t.tenantId, t.vehicleId],
      foreignColumns: [vehicle.tenantId, vehicle.id],
    }),
    foreignKey({
      columns: [t.tenantId, t.customerId],
      foreignColumns: [customer.tenantId, customer.id],
    }),
    uniqueIndex('vehicle_customer_one_open_uq')
      .on(t.vehicleId)
      .where(sql`${t.validTo} is null`),
  ],
);

export const appointment = pgTable(
  'appointment',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: tenantId(),
    locationId: uuid('location_id').notNull(),
    customerId: uuid('customer_id'),
    vehicleId: uuid('vehicle_id'),
    /** UTC instant exactly as the app sent it. */
    scheduledAt: timestamptz('scheduled_at').notNull(),
    status: appointmentStatus('status').notNull().default('scheduled'),
    note: text('note'),
    cancellationReason: text('cancellation_reason'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    version: version(),
  },
  (t) => [
    unique('appointment_tenant_id_uq').on(t.tenantId, t.id),
    foreignKey({
      columns: [t.tenantId, t.locationId],
      foreignColumns: [location.tenantId, location.id],
    }),
    foreignKey({
      columns: [t.tenantId, t.customerId],
      foreignColumns: [customer.tenantId, customer.id],
    }),
    foreignKey({
      columns: [t.tenantId, t.vehicleId],
      foreignColumns: [vehicle.tenantId, vehicle.id],
    }),
    index('appointment_location_time_idx').on(t.tenantId, t.locationId, t.scheduledAt),
  ],
);

export const serviceVisit = pgTable(
  'service_visit',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: tenantId(),
    locationId: uuid('location_id').notNull(),
    customerId: uuid('customer_id').notNull(),
    vehicleId: uuid('vehicle_id').notNull(),
    appointmentId: uuid('appointment_id'),
    status: visitStatus('status').notNull().default('open'),
    customerNameSnapshot: text('customer_name_snapshot').notNull(),
    plateSnapshot: text('plate_snapshot').notNull(),
    odometerKm: integer('odometer_km'),
    odometerUnavailableReason: text('odometer_unavailable_reason'),
    openedAt: timestamptz('opened_at').notNull().defaultNow(),
    resultSummary: text('result_summary'),
    pendingItemsReason: text('pending_items_reason'),
    cancellationReason: text('cancellation_reason'),
    closedAt: timestamptz('closed_at'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    version: version(),
  },
  (t) => [
    unique('service_visit_tenant_id_uq').on(t.tenantId, t.id),
    foreignKey({
      columns: [t.tenantId, t.locationId],
      foreignColumns: [location.tenantId, location.id],
    }),
    foreignKey({
      columns: [t.tenantId, t.customerId],
      foreignColumns: [customer.tenantId, customer.id],
    }),
    foreignKey({
      columns: [t.tenantId, t.vehicleId],
      foreignColumns: [vehicle.tenantId, vehicle.id],
    }),
    foreignKey({
      columns: [t.tenantId, t.appointmentId],
      foreignColumns: [appointment.tenantId, appointment.id],
    }),
    uniqueIndex('service_visit_appointment_uq')
      .on(t.appointmentId)
      .where(sql`${t.appointmentId} is not null`),
    check(
      'service_visit_odometer_ck',
      sql`(${t.odometerKm} is not null)::int + (${t.odometerUnavailableReason} is not null)::int = 1`,
    ),
    check(
      'service_visit_closure_fields',
      sql`(${t.status} = 'open' and ${t.closedAt} is null and ${t.resultSummary} is null and ${t.pendingItemsReason} is null and ${t.cancellationReason} is null)
        or (${t.status} = 'closed' and ${t.closedAt} is not null and coalesce(btrim(${t.resultSummary}), '') <> '' and ${t.cancellationReason} is null)
        or (${t.status} = 'canceled' and coalesce(btrim(${t.cancellationReason}), '') <> '' and ${t.closedAt} is null and ${t.resultSummary} is null and ${t.pendingItemsReason} is null)`,
    ),
    index('service_visit_opened_idx').on(t.tenantId, t.openedAt),
    index('service_visit_vehicle_idx').on(t.tenantId, t.vehicleId),
    index('service_visit_customer_idx').on(t.tenantId, t.customerId),
  ],
);

/** Append-only. National ID is stored but every API returns it masked. */
export const visitHandover = pgTable(
  'visit_handover',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: tenantId(),
    visitId: uuid('visit_id').notNull(),
    kind: handoverKind('kind').notNull(),
    name: text('name').notNull(),
    phone: text('phone'),
    nationalId: text('national_id'),
    staffMembershipId: uuid('staff_membership_id').notNull(),
    occurredAt: timestamptz('occurred_at').notNull().defaultNow(),
    createdAt: createdAt(),
  },
  (t) => [
    unique('visit_handover_tenant_id_uq').on(t.tenantId, t.id),
    foreignKey({
      columns: [t.tenantId, t.visitId],
      foreignColumns: [serviceVisit.tenantId, serviceVisit.id],
    }),
    foreignKey({
      columns: [t.tenantId, t.staffMembershipId],
      foreignColumns: [tenantMembership.tenantId, tenantMembership.id],
    }),
    uniqueIndex('visit_handover_kind_uq').on(t.visitId, t.kind),
  ],
);

/** Append-only business timeline; clients localise `event_code`. */
export const recordHistory = pgTable(
  'record_history',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: tenantId(),
    subjectType: text('subject_type').notNull(),
    subjectId: uuid('subject_id').notNull(),
    visitId: uuid('visit_id'),
    eventCode: text('event_code').notNull(),
    eventData: jsonb('event_data').notNull().default({}),
    actorMembershipId: uuid('actor_membership_id').notNull(),
    locationId: uuid('location_id'),
    occurredAt: timestamptz('occurred_at').notNull().defaultNow(),
    createdAt: createdAt(),
  },
  (t) => [
    unique('record_history_tenant_id_uq').on(t.tenantId, t.id),
    foreignKey({
      columns: [t.tenantId, t.visitId],
      foreignColumns: [serviceVisit.tenantId, serviceVisit.id],
    }),
    foreignKey({
      columns: [t.tenantId, t.actorMembershipId],
      foreignColumns: [tenantMembership.tenantId, tenantMembership.id],
    }),
    index('record_history_subject_idx').on(t.tenantId, t.subjectType, t.subjectId, t.occurredAt),
    index('record_history_visit_idx').on(t.tenantId, t.visitId, t.occurredAt),
  ],
);

# Slice 2 — Front desk: design

Status: draft for user approval (issue #4). Parent spec: [PWA platform design](2026-12-29-pwa-platform-design.md) §11, slice 2. Normative sources: [PLAN.md](../../PLAN.md), [ERD.md](../../ERD.md) §B and §D, [FLOWS.md](../../FLOWS.md) F2, F3, F5, F6, F11. Builds on [slice 1](2026-12-30-slice-1-identity-tenancy-design.md).

## Intent

Let reception staff do the front-desk job for real: find or register a customer and vehicle, book an appointment, receive the vehicle, open a visit, and read what happened before. After this slice a staff member can take a car from "phone call" to "open visit with a signed-off drop-off person", and anyone with read rights can see a customer's or vehicle's full history across the tenant's locations.

## Goals

- Schema from ERD §B (`customer`, `customer_contact`, `vehicle`, `vehicle_customer`, `appointment`, `service_visit`, `visit_handover`) and the human timeline `record_history` from §D. Composite `(tenant_id, id)` foreign keys and forced RLS on every table, as in slice 1.
- Customers: person or organization (organization needs a primary contact), create, edit with `version` checks, deactivate.
- Vehicles: plate (free text, foreign allowed), optional VIN with a warning when absent, make/model, create, edit, change of the current primary customer with the earlier associations kept.
- Search over the whole tenant for customers (name, phone) and vehicles (plate, VIN). Possible duplicates are shown, never merged.
- Appointments: list by location and day, create, edit, cancel. Every instant is UTC; the app converts to and from the device's local time (FLOWS F2).
- Intake (F5): open a visit at the active location from an appointment or as a walk-in; the drop-off person's name and phone are required; odometer or a reason it is unavailable; complaint. An appointment converts at most once.
- Visits (F6): filtered list (status, location, date), detail with handovers and timeline. Operations and photos appear as empty sections until slice 3.
- History (F11): customer card and vehicle card list associations and visits with their immutable service location.
- Staff PWA screens for all of the above, in TR/EN/ES.
- Database audit triggers on the new business tables (ERD §D), plus timeline rows for the events below.
- Tests: two tenants and two locations; see Verification.

## Non-goals (later slices)

- Plate/VIN/odometer capture from photos, OCR, intake images and all media storage (slices 3–4). Intake in this slice is manual entry only.
- Visit closure, cancellation, the pickup handover, operations, checklists, parts, amendments, audit viewer (slice 3).
- Editing an open visit (`visit.update_open`) arrives with operations in slice 3; the key already exists in the catalog.
- Merging duplicates, importing records, customer-facing portal.

## Anti-goals

- A record reachable across tenants by any guessed id, direct repository call, or search.
- Trusting the device clock for anything except the appointment time the user chose.
- Silent data repair: a customer or vehicle is never created, merged or relinked as a side effect of another action.

## Approaches considered

1. **Chosen: plain modules per aggregate** (`customers`, `vehicles`, `appointments`, `visits`, `history`) on the slice 1 foundations (`TxRunner`, permission guard, `AuditWriter`). Each module owns its repository and use cases; cross-module calls go through exported services.
2. **Rejected: one "front-desk" module.** Fewer files, but appointments, visits and customers change for different reasons and slice 3 will extend visits heavily.
3. **Rejected: event-sourced history.** Overkill; `record_history` is a plain append-only table written in the same transaction.

For intake, two shapes were weighed. **Chosen:** the wizard resolves customer and vehicle through their own endpoints first, then `POST /visits` takes their ids, so the visit write is one short transaction. **Rejected:** one giant intake endpoint that creates customer, vehicle and visit inline; it avoids a rare orphan customer but couples three aggregates and makes retries ambiguous.

## Design

### Data

Follows ERD §B exactly, with these concretisations:

- Every mutable table has `version`, `created_at`, `updated_at`; `visit_handover` and `record_history` are append-only.
- `customer.status`, `vehicle.status`: `active | inactive`. `appointment.status`: `scheduled | canceled | converted`. `service_visit.status`: `open | closed | canceled` (only `open` is written in this slice; the enum is complete so slice 3 needs no migration for it).
- `vehicle.normalized_plate` is the plate upper-cased with everything except letters and digits removed (Unicode-aware, `İ`/`ı` mapped to `I`). `vehicle.normalized_vin` is upper-cased and trimmed; unique per tenant when present.
- A derived `search_text` column on `customer` (name parts, organization name, contact names) and `vehicle` (plate, VIN, make, model), maintained by the application with a diacritic- and Turkish-case-insensitive fold, so "ilker" finds "İlker". Phone search compares digits only. No trigram or full-text index until pilot queries need one.
- `record_history.visit_id` is nullable: appointment events carry `subject_type = 'appointment'` and no visit.
- `service_visit` keeps `customer_name_snapshot` and `plate_snapshot` from intake.
- Partial unique indexes: one open `vehicle_customer` row per vehicle; non-null `service_visit.appointment_id`; `visit_handover (visit_id, kind)`.

### Audit and timeline

- A generic trigger function writes `audit_event` rows for INSERT/UPDATE/DELETE on the seven new tables, reading `app.tenant_id`, `app.user_id` and `app.request_id` from the transaction settings and `location_id` from the row when it has one. The app role cannot disable it or edit `audit_event`.
- `record_history` rows are written by the use case in the same transaction as the change: `appointment.created|updated|canceled|converted`, `visit.opened`, `visit.handover.dropoff`. Rows carry `event_code` and `event_data`, never rendered text; the client localises them. `actor_name_snapshot` is copied at write time.
- A rollback of the business change removes both; a test forces a failure after the business write and asserts no audit or history row survives.

### API (all under `/api/v1`, tenant-scoped, Zod contracts in `@ge/contracts`)

| Route | Permission | Notes |
| --- | --- | --- |
| `GET /customers?q=` | `customer.read` | max 20, tenant-wide |
| `POST /customers`, `PATCH /customers/:id` | `customer.create`, `customer.update` | `version`; organization requires primary contact |
| `GET /customers/:id` | `customer.read` | includes contacts |
| `GET /customers/:id/history` | `history.read` | vehicles with associations, visits with location |
| `GET /vehicles?q=` | `vehicle.read` | by plate, VIN, make/model |
| `POST /vehicles`, `PATCH /vehicles/:id` | `vehicle.create`, `vehicle.update_open` | `409 vin_taken`; edit rejected once a visit of this vehicle is closed (`409 vehicle_locked`, amendment arrives in slice 3) |
| `PUT /vehicles/:id/customer` | `vehicle.update_open` | ends the open association, starts a new one |
| `GET /vehicles/:id`, `GET /vehicles/:id/history` | `vehicle.read`, `history.read` | |
| `GET /appointments?locationId&from&to` | `appointment.read` | `from`/`to` are UTC instants, half-open, at most 31 days |
| `POST /appointments`, `PATCH /appointments/:id`, `POST /appointments/:id/cancel` | `appointment.create/update/cancel` | location write rule below |
| `GET /visits?locationId&status&from&to` | `visit.read` | |
| `POST /visits` | `visit.create` | intake; body carries `appointmentId?`, `customerId`, `vehicleId`, odometer or reason, complaint, drop-off person |
| `GET /visits/:id` | `visit.read` | handovers (national id masked) and timeline |

Rules shared by the visit and appointment writes:

- Read access spans all locations of the tenant. A write needs the active session location to be one the user is assigned to, and the record's location to equal it (`403 wrong_location` otherwise). Customer and vehicle writes are tenant-wide and need only the permission.
- `POST /visits` sets the location to the active location; it cannot be changed afterwards. It requires the customer to be the vehicle's current primary customer (`409 customer_not_current`), an active customer and vehicle, and exactly one of `odometerKm` or `odometerUnavailableReason`. With `appointmentId` the appointment must be `scheduled` at the same location, is marked `converted` in the same transaction, and a second conversion fails (`409 appointment_already_converted`).
- Receiving staff and `occurred_at` come from the request and the server clock, never from the body.
- `409 version_conflict` on stale `version`.

### Appointment time

- All instants are UTC. The form shows the device's time zone next to the time field; the app converts the chosen local date and time to a UTC instant (`scheduledAt`, ISO 8601 with `Z`) and sends only that. The server validates that it is a valid instant, stores it unchanged and returns it in UTC. There is no zone snapshot and no server-side zone, offset or daylight-saving handling.
- The day list is requested as `from` and `to` (half-open UTC range) that the app computes from the device's local day, so a 23- or 25-hour day on a DST change is covered by the client's `Intl`/`Date` arithmetic. `GET /appointments` rejects a range longer than 31 days.
- `location.time_zone` (slice 1) stays as location data and is not used by appointments.
- Tests: the server stores and returns the same instant it was sent; the range filter is half-open (an instant exactly at `to` is excluded); the client conversion has table-driven tests around a spring-forward and a fall-back day.

### Staff PWA

- New navigation entries: **Appointments**, **Customers & vehicles**, **Visits**, shown by permission. The location switcher from slice 1 stays in the header; appointments and visits default to the active location.
- Screens: appointment list and form (with the device's time-zone label); customer/vehicle search with duplicate hints and the create forms (person or organization); intake wizard (appointment or walk-in → customer/vehicle → odometer and complaint → drop-off person → review); visit list and detail; customer and vehicle history cards.
- Missing VIN shows a warning, not an error. Foreign plates are accepted as typed.
- All text goes through `@ge/i18n` with TR/EN/ES parity. Layout follows the prototype's appointment, intake and visit views; parity is checked after the UI tasks.

## Decisions (pending your approval)

- Intake takes no photos in this slice; manual entry only. Intake images join the media work in slice 3.
- Wizard resolves customer and vehicle first, then opens the visit (see Approaches).
- Appointments are plain UTC instants converted by the app from the device's local time; no location-zone logic on the server (user decision, 2026-12-31). A tenant with locations in several time zones can revisit this later.

## Calls made by the designer (for you to check)

- Search matches on a folded `search_text` column with contains semantics, limited to 20 results; no pg_trgm yet.
- VIN is normalised and unique per tenant but not validated against ISO 3779 (old and foreign vehicles); the form warns when it is not 17 characters.
- A drop-off national ID is stored but returned masked (last three characters) by every endpoint; no endpoint returns it in full in V1.
- History views (`/history`) need `history.read`; visit list and detail need only `visit.read`.
- Changing a vehicle's primary customer needs `vehicle.update_open`; the intake check `customer_not_current` makes the receptionist do it explicitly first.
- Deactivating a customer or vehicle with an open visit is rejected (`409 has_open_visit`).
- `visit.update_open` has no endpoint yet; open-visit edits come with operations.
- Audit uses database triggers (as ERD §D says) rather than application calls, because the business tables are written from several modules.

## Verification

- Integration tests (Testcontainers), two tenants, two locations:
  - isolation: guessed ids, direct repository calls and search across tenants return nothing and write nothing;
  - wrong-location write denial and cross-location read for appointments and visits;
  - appointment-to-visit uniqueness, including two concurrent conversions;
  - concurrent edits return `version_conflict`;
  - VIN uniqueness, absent VIN allowed, foreign plate accepted, plate and Turkish-letter search folding;
  - person and organization rules, primary contact, association history after a customer change;
  - audit and timeline rows commit and roll back with the business write; server-clock UTC timestamps despite an incorrect device clock;
  - appointment instants stored and returned unchanged, and half-open UTC range day lists.
- Unit tests: plate/VIN/search normalisation, the client's local-to-UTC conversion across DST days, contract schemas.
- Staff PWA tests for the forms and wizard; an end-to-end flow (create customer and vehicle, book, receive, see history) in `e2e/tests/`.
- Visual parity with `docs/pwa-prototype` after the UI tasks.

## Left to the builder

- Internal module layout under `apps/server/src/` and `apps/staff/src/`.
- The client-side date handling (`Intl`/`Date` or a small library) for local-to-UTC conversion, provided the table-driven tests pass.
- Exact copy in TR/EN/ES with key parity, and component-level layout.

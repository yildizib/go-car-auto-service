# Slice 2 — Front Desk Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans (inline, no subagents) to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Reception can register customers and vehicles, book and manage appointments, receive a vehicle (intake with drop-off handover), and see visit lists, visit details and customer/vehicle history, all tenant-isolated and audited.

**Architecture:** One plain NestJS module per aggregate (`customers`, `vehicles`, `appointments`, `visits`, `history`) under `apps/server/src/front-desk/`, following the `tenant-admin` layout (controller + service, `@Tx()` transaction, `@RequirePermissions`). Tables get forced RLS and composite `(tenant_id, id)` FKs. A generic DB trigger writes `audit_event` rows; use cases write `record_history` rows in the same transaction. The staff PWA adds Appointments, Customers & vehicles and Visits screens; the intake wizard resolves customer and vehicle first, then calls `POST /visits`.

**Tech Stack:** NestJS 12 + Fastify, nestjs-zod, Drizzle ORM + PostgreSQL (Testcontainers), `@ge/contracts` (zod), orval API client, React + TanStack Router/Query, `@ge/ui`, `@ge/i18n` (tr/en/es), Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-31-slice-2-front-desk-design.md` (binding). Also `docs/PLAN.md`, `docs/FLOWS.md` (F2, F3, F5, F6, F11), `docs/ERD.md` §B/§D.

## Global Constraints

- Branch `codex/feature/front-desk-4`, issue #4. Commit subject `#4: <summary>`; message ends with `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`, then a last line `AI-claude-sonnet-5-5`. No push, PR or merge unless the user asks.
- **Run every shell command through `rtk`** (use `pnpm run typecheck`; `rtk pnpm typecheck` prints tsc help). Before each task-done: `pnpm lint && pnpm run typecheck && pnpm test`, plus `pnpm --filter @ge/server test:int` for server tasks.
- After changing `@ge/contracts`, `@ge/ui` or `@ge/i18n`, run `pnpm --filter <pkg> build` (consumers read `dist`).
- Every new tenant table: `tenant_id`, composite `(tenant_id, id)` unique, composite tenant FKs, `ENABLE`+`FORCE` RLS with `tenant_isolation` (`ge_app`) and `platform_all` (`ge_platform`) policies. `test/db/rls-guard.int.test.ts` must stay green.
- Mutable tables: `version bigint not null default 1`, `created_at`, `updated_at`. `visit_handover` and `record_history` are append-only (`REVOKE UPDATE, DELETE`). All instants are UTC `timestamptz`; the server clock supplies `occurred_at`/`created_at`.
- A foreign-tenant ID is invisible through RLS → `404`, never `403`. A stale `version` → `409 { code: 'version_conflict' }`.
- Appointment time is a plain UTC instant (`scheduledAt`, ISO with `Z`) stored unchanged. No time-zone conversion on the server. Day lists are half-open UTC ranges (`from` inclusive, `to` exclusive, at most 31 days).
- Reads span all tenant locations. Appointment and visit **writes** require the active session location (`@RequireActiveLocation`) to equal the record's location, otherwise `403 wrong_location`.
- National ID is stored but every API response returns it masked (last three characters visible).
- No secrets or personal paths in the repo. Docs change in the same task as behaviour (ERD, PLAN, FLOWS, WORKFLOW, README).
- Visual parity with `docs/pwa-prototype`: run `pnpm --filter @ge/e2e test:visual` after each UI task (Tasks 9–12).
- React gotcha: sibling forms at the same position need distinct `key`s.

## Review Focus

1. **Cross-tenant access through guessed IDs, direct repository calls and search.**
   - Expected: tenant-A token with a tenant-B customer, vehicle, appointment or visit ID → `404`; search never returns B rows; a B vehicle ID in `POST /visits` → `404`.
   - Tests: Task 8 (`front-desk-isolation.int.test.ts`), Task 1 (direct SQL).
2. **Two receptionists converting the same appointment at once.**
   - Expected: exactly one `201`, the other `409 appointment_already_converted`; one visit row exists.
   - Test: Task 6 (`Promise.all`).
3. **Turkish letters in search and plates.**
   - Expected: `İSTANBUL`, `istanbul`, `Istanbul` and `ıstanbul` find the same customer; plate `34 abc 123`, `34-ABC-123` and `34ABC123` match one vehicle; foreign plates (`B-AB 1234`) are accepted.
   - Tests: Task 1 (normalisation unit), Task 3 and 4 (search).
4. **Local-time to UTC conversion on DST days (client).**
   - Expected: 02:30 on a spring-forward day and 01:30 on a fall-back day each produce a valid, deterministic UTC instant; the day range for those days is 23 h / 25 h long and half-open.
   - Test: Task 9 (table-driven).
5. **Sensitive and inactive data leaking or slipping through.**
   - Expected: drop-off national ID is never returned unmasked; an inactive customer or vehicle cannot open a visit; deactivating one with an open visit → `409 has_open_visit`; failure after a business write leaves no audit or history row.
   - Tests: Task 6 and Task 7.

---

### Task 1: Front-desk schema, RLS, audit triggers, normalisation

**Files:**
- Create:
  - `apps/server/src/db/schema/front-desk.ts`
  - `apps/server/src/common/normalize.ts` (+ `normalize.test.ts`)
  - `apps/server/drizzle/0003_front_desk.sql` (generated), `0004_front_desk_rls_audit.sql` (`drizzle-kit generate --custom`)
  - `apps/server/test/db/front-desk-schema.int.test.ts`
- Modify: `apps/server/src/db/schema/index.ts`, `apps/server/test/support/seed.ts` (add `customer`, `vehicle`, `appointment`, `visit` seed helpers), `docs/ERD.md` §B/§D.

**Interfaces:**
- Produces Drizzle tables: `customer`, `customerContact`, `vehicle`, `vehicleCustomer`, `appointment`, `serviceVisit`, `visitHandover`, `recordHistory`.
- Produces from `normalize.ts`:
  - `normalizePlate(input: string): string` — upper-case (Turkish `i`/`ı`/`İ` → `I`), keep letters and digits only;
  - `normalizeVin(input: string): string` — trim, upper-case;
  - `foldSearch(input: string): string` — lower-case with Turkish folding (`İ I ı i`→`i`, `ş→s`, `ğ→g`, `ü→u`, `ö→o`, `ç→c`), strip other diacritics, collapse whitespace;
  - `digitsOnly(input: string): string`;
  - `maskNationalId(value: string | null): string | null` — all but the last three characters become `*`.

Column rules (spec "Data"):
- `customer(kind person|organization, display_name, status active|inactive, search_text, version…)`; `customer_contact(customer_id, name, phone, email, is_primary)`; organization requires one primary contact (enforced in the service, partial unique index on one primary per customer).
- `vehicle(plate, normalized_plate, vin null, normalized_vin null, make, model, year null, status, search_text…)`; unique `(tenant_id, normalized_vin)` where not null.
- `vehicle_customer(vehicle_id, customer_id, valid_from, valid_to null)`; partial unique: one row with `valid_to is null` per vehicle.
- `appointment(location_id, customer_id null, vehicle_id null, scheduled_at, status scheduled|canceled|converted, note, cancellation_reason null…)`.
- `service_visit(location_id, customer_id, vehicle_id, appointment_id null unique-when-not-null, status open|closed|canceled, customer_name_snapshot, plate_snapshot, odometer_km null, odometer_unavailable_reason null, opened_at…)`; check: exactly one of the two odometer columns is set.
- `visit_handover(visit_id, kind dropoff|pickup, name, phone, national_id null, staff_membership_id, occurred_at)`; unique `(visit_id, kind)`.
- `record_history(subject_type, subject_id, visit_id null, event_code, event_data jsonb, actor_membership_id, location_id null, occurred_at)`.
- `0004`: RLS + policies for all eight tables; `REVOKE UPDATE, DELETE` on `visit_handover` and `record_history`; one trigger function `audit_row_change()` (reads `app.tenant_id`, `app.user_id`, `app.request_id`, row `location_id`) attached AFTER INSERT/UPDATE/DELETE to the seven mutable/handover tables except `record_history`.

- [ ] **Step 1: Write failing tests**
  - `normalize.test.ts`: `normalizePlate('34 abc 123') === '34ABC123'`; `normalizePlate('34-ıİ 1') === '34II1'`; `foldSearch('İSTANBUL Şişli') === 'istanbul sisli'`; `maskNationalId('12345678901') === '********901'`, `maskNationalId(null) === null`; `normalizeVin(' wvw… ')` trimmed and upper-cased.
  - `front-desk-schema.int.test.ts`: all eight tables have RLS enabled and forced; a tenant-A session sees zero tenant-B rows (direct SQL); a cross-tenant FK insert fails; second open `vehicle_customer` for one vehicle fails; duplicate non-null VIN in a tenant fails, same VIN in another tenant succeeds, two NULL VINs succeed; two visits with one `appointment_id` fail; odometer check rejects both-set and neither-set; `UPDATE`/`DELETE` on `record_history` and `visit_handover` is denied; an INSERT into `customer` through `TxRunner.tenant` produces an `audit_event` with the right tenant, actor and request id.
- [ ] **Step 2:** Run `rtk pnpm --filter @ge/server test:int front-desk-schema` and the unit test. Expected: FAIL (tables and module missing).
- [ ] **Step 3:** Implement the schema and `normalize.ts`; `pnpm --filter @ge/server exec drizzle-kit generate` then `generate --custom --name front_desk_rls_audit` and hand-write RLS/trigger SQL. Update ERD (status enums, `search_text`, trigger audit, `record_history`).
- [ ] **Step 4:** Run the same tests plus `rls-guard.int.test.ts` and `drizzle-kit check`. Expected: PASS.
- [ ] **Step 5:** Commit `#4: add front desk schema, RLS and audit triggers`.

### Task 2: Front-desk contracts

**Files:**
- Create: `packages/contracts/src/schemas/{customers,vehicles,appointments,visits,history}.ts` with a `.test.ts` each.
- Modify: `packages/contracts/src/index.ts`.

**Interfaces (zod schema + inferred type, `XSchema` / `X`):**
- `CustomerView { id, kind, displayName, status, contacts: ContactView[], version }`, `CreateCustomerRequest`, `UpdateCustomerRequest` (all optional + `version`), `CustomerSearchResult` (list item with primary phone and plates count).
- `VehicleView { id, plate, vin, make, model, year, status, currentCustomer: {id, displayName} | null, vinWarning: boolean, version }`, `CreateVehicleRequest` (optional `customerId`), `UpdateVehicleRequest`, `SetVehicleCustomerRequest { customerId, version }`.
- `AppointmentView { id, locationId, customer, vehicle, scheduledAt, status, note, version }`; `CreateAppointmentRequest { scheduledAt, customerId?, vehicleId?, note? }`; `scheduledAt` is `z.string().datetime()` requiring `Z`; `ListAppointmentsQuery { locationId, from, to }` with `to > from` and `to - from <= 31 days`; `CancelAppointmentRequest { reason, version }`.
- `OpenVisitRequest { customerId, vehicleId, appointmentId?, odometerKm?, odometerUnavailableReason?, dropoff: { name, phone, nationalId? } }` — refine: exactly one of the odometer fields; `VisitView`, `VisitDetailView` (handovers with masked national ID + `timeline: HistoryEntry[]`), `HistoryEntry { id, eventCode, eventData, actor, occurredAt, locationId, visitId }`.
- Error codes const `FRONT_DESK_ERROR_CODES` (`vin_taken`, `vehicle_locked`, `customer_not_current`, `appointment_already_converted`, `has_open_visit`, `wrong_location`, `version_conflict`).

- [ ] **Step 1:** Write failing schema tests: `scheduledAt` without `Z` rejected; range of 32 days rejected and `to <= from` rejected; odometer both/neither rejected; organization without contact rejected at the request schema; `OpenVisitRequest` accepts `odometerUnavailableReason` alone.
- [ ] **Step 2:** `rtk pnpm --filter @ge/contracts test`. Expected: FAIL.
- [ ] **Step 3:** Implement the schemas (zod); export from the index.
- [ ] **Step 4:** Run tests + `pnpm --filter @ge/contracts build`. Expected: PASS.
- [ ] **Step 5:** Commit `#4: add front desk contracts`.

### Task 3: Customers module

**Files:**
- Create in `apps/server/src/front-desk/customers/`: `customers.controller.ts`, `customers.service.ts`; `apps/server/src/front-desk/front-desk.module.ts`.
- Modify: `apps/server/src/app/app.module.ts`.
- Tests: `apps/server/test/front-desk/customers.int.test.ts`, `test/front-desk/helpers.ts` (tenants A/B, two locations each, tokens with Reception/Chief/Technician roles).

**Interfaces (under `/api/v1`, `operationId`s `searchCustomers`, `createCustomer`, `getCustomer`, `updateCustomer`):**
- `GET /customers?q=` (`customer.read`, ≤ 20 rows, empty/short `q` returns recent): contains-match over `search_text`, plus digits-only phone match. Each hit carries `duplicateHint` ids when `POST` finds same phone or exact folded name.
- `POST /customers` (`customer.create`) → `201 { customer, duplicates: CustomerSearchResult[] }` — never merges or blocks. `PATCH /customers/:id` (`customer.update`, `version`). `GET /customers/:id`.
- Deactivating (`status: inactive`) with an open visit → `409 has_open_visit`.
- `CustomersService` signatures: `search(tx, q)`, `create(tx, actor, dto)`, `update(tx, actor, id, dto)`, `get(tx, id)`; `search_text` is recomputed with `foldSearch` on every write.

- [ ] **Step 1: Write failing tests:** create person and organization (organization without primary contact 400); search `ISTANBUL`/`ıstanbul` finds a customer named `İstanbul Oto`; phone `0532 111 22 33` finds the stored `+90 532 111 2233` digits suffix match; creating a second customer with the same phone returns the first in `duplicates` and still `201`; stale `version` → `409 version_conflict`; Technician without `customer.create` → `403`; tenant-B ID → `404`; search never returns B; each write leaves one `audit_event`.
- [ ] **Step 2:** Run `rtk pnpm --filter @ge/server test:int customers`. Expected: FAIL.
- [ ] **Step 3:** Implement the controller/service; register `FrontDeskModule`.
- [ ] **Step 4:** Run. Expected: PASS.
- [ ] **Step 5:** Commit `#4: add customers API with duplicate hints`.

### Task 4: Vehicles module

**Files:**
- Create: `apps/server/src/front-desk/vehicles/{vehicles.controller.ts,vehicles.service.ts}`, `apps/server/test/front-desk/vehicles.int.test.ts`.
- Modify: `front-desk.module.ts`.

**Interfaces (operationIds `searchVehicles`, `createVehicle`, `getVehicle`, `updateVehicle`, `setVehicleCustomer`):**
- `GET /vehicles?q=` (`vehicle.read`; ≤ 20): matches `normalized_plate`, VIN, make/model via `search_text`.
- `POST /vehicles` (`vehicle.create`): plate free text; `409 vin_taken` on duplicate normalized VIN; with `customerId` also inserts the open `vehicle_customer`. Response includes `vinWarning` when VIN is missing or not 17 chars.
- `PATCH /vehicles/:id` (`vehicle.update_open`, `version`): `409 vehicle_locked` once any visit for the vehicle is `closed`.
- `PUT /vehicles/:id/customer` (`vehicle.update_open`): closes the open `vehicle_customer` (`valid_to = now()`), opens a new one in one transaction.
- Deactivate with an open visit → `409 has_open_visit`.

- [ ] **Step 1: Write failing tests:** plate `34 abc 123` found by `34-ABC-123`; foreign plate accepted; duplicate VIN `409 vin_taken` but same VIN in tenant B ok; two vehicles with no VIN ok; `vinWarning` true for 10-char VIN; `PUT customer` leaves exactly one open row and one closed row with continuous `valid_to`/`valid_from`; concurrent `PUT customer` calls leave exactly one open row; patch after a closed visit (seeded) → `409 vehicle_locked`; tenant-B vehicle ID → `404`; customer from tenant B in `PUT` → `404`.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run. Expected: PASS.
- [ ] **Step 5:** Commit `#4: add vehicles API with effective-dated primary customer`.

### Task 5: Appointments module

**Files:**
- Create: `apps/server/src/front-desk/appointments/{appointments.controller.ts,appointments.service.ts}`, `apps/server/src/front-desk/history/history.writer.ts` (shared `HistoryWriter.record(tx, actor, {subjectType, subjectId, visitId?, eventCode, eventData, locationId?})`), `apps/server/test/front-desk/appointments.int.test.ts`.

**Interfaces (operationIds `listAppointments`, `createAppointment`, `updateAppointment`, `cancelAppointment`):**
- `GET /appointments?locationId&from&to` (`appointment.read`): any tenant location, `scheduled_at >= from AND < to`, ordered by `scheduled_at`.
- `POST /appointments` (`appointment.create`), `PATCH /appointments/:id` (`appointment.update`, `version`), `POST /appointments/:id/cancel` (`appointment.cancel`, reason required). Writes use `@RequireActiveLocation`; the record's location is the active location, and a PATCH/cancel of another location's appointment → `403 wrong_location`.
- Each write records `appointment.created|updated|canceled` through `HistoryWriter` in the same transaction.
- `scheduledAt` is stored and returned unchanged.

- [ ] **Step 1: Write failing tests:** `2027-03-28T01:30:00Z` round-trips exactly; range is half-open (an appointment at exactly `to` is excluded, at `from` included); range of 32 days → 400; reads span both locations of the tenant; write from location 2 on a location-1 appointment → `403 wrong_location`; canceled appointment cannot be edited (`409 appointment_not_scheduled`); stale version → `409`; B tenant ID → `404`; audit row and `record_history` row both present; forced failure after the business write (test-only hook via a throwing `HistoryWriter` stub) leaves neither the appointment, audit nor history row.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run. Expected: PASS.
- [ ] **Step 5:** Commit `#4: add appointments API with UTC instants`.

### Task 6: Visits and intake

**Files:**
- Create: `apps/server/src/front-desk/visits/{visits.controller.ts,visits.service.ts}`, `apps/server/test/front-desk/visits.int.test.ts`.

**Interfaces (operationIds `listVisits`, `openVisit`, `getVisit`):**
- `GET /visits?locationId&status&from&to` (`visit.read`): all tenant locations; range on `opened_at`, half-open, ≤ 31 days.
- `POST /visits` (`visit.create`, `@RequireActiveLocation`): validates the `OpenVisitRequest` contract; location = active location; rules: customer and vehicle active and in tenant (`404` otherwise), customer must be the vehicle's open primary customer (`409 customer_not_current`), inactive → `409 customer_inactive`/`vehicle_inactive`; with `appointmentId`: appointment `scheduled`, same location (`403 wrong_location`), marked `converted` in the same transaction, second conversion `409 appointment_already_converted`. Inserts visit with `customer_name_snapshot`, `plate_snapshot`, the `dropoff` handover (server staff + `occurred_at`), and history `visit.opened`, `visit.handover.dropoff`, plus `appointment.converted` when applicable.
- `GET /visits/:id` (`visit.read`): visit, handovers (national ID masked), timeline from `record_history` by `visit_id`.

- [ ] **Step 1: Write failing tests:** happy path creates visit, handover, three history rows and snapshots; response and `GET` never contain the raw national ID (assert the full JSON string lacks it and shows `********901`); both-odometer and neither → 400; `odometerUnavailableReason` alone accepted; customer not current → `409 customer_not_current`; inactive customer/vehicle blocked; two parallel `POST /visits` with one `appointmentId` → one `201`, one `409 appointment_already_converted`, one visit row; other-location appointment → `403 wrong_location`; list spans both locations while a write from the wrong active location fails; B tenant IDs → `404`; failure injected after the visit insert leaves no visit, handover, history or audit row.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement; use `INSERT … ON CONFLICT` / the partial unique index to serialise conversions.
- [ ] **Step 4:** Run. Expected: PASS.
- [ ] **Step 5:** Commit `#4: add visit intake with drop-off handover`.

### Task 7: Customer and vehicle history

**Files:**
- Create: `apps/server/src/front-desk/history/{history.controller.ts,history.service.ts}`, `apps/server/test/front-desk/history.int.test.ts`.

**Interfaces (operationIds `getCustomerHistory`, `getVehicleHistory`):**
- `GET /customers/:id/history` and `GET /vehicles/:id/history` (`history.read`): `{ visits: VisitView[], appointments: AppointmentView[], associations?: {customer, validFrom, validTo}[] , timeline: HistoryEntry[] }`, newest first; reads span all locations.

- [ ] **Step 1: Write failing tests:** history of a vehicle shows visits from both locations and a past owner association after `PUT customer`; customer history shows only that customer's visits; Technician without `history.read` → `403`; B tenant ID → `404`; timeline ordering by server `occurred_at`.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run. Expected: PASS.
- [ ] **Step 5:** Commit `#4: add customer and vehicle history`.

### Task 8: OpenAPI, API client and isolation suite

**Files:**
- Create: `apps/server/test/front-desk/front-desk-isolation.int.test.ts`.
- Modify: `packages/api-client/openapi.json`, generated client (run `pnpm api:generate`), `apps/server/test/openapi/refs.int.test.ts` if new DTO names need relinking, `docs/FLOWS.md` (status codes for F2, F3, F5, F6), `docs/PLAN.md` acceptance.

- [ ] **Step 1: Write failing tests:** isolation suite — with tenants A/B each having customer, vehicle, appointment, visit: every `GET/PATCH/POST` route by a B ID with an A token → `404`; every list contains only A rows; direct service calls through `TxRunner.tenant(A)` return no B rows; wrong-location writes → `403 wrong_location` across appointments and visits; the `refs` OpenAPI test passes with all new DTOs.
- [ ] **Step 2:** Run `rtk pnpm --filter @ge/server test:int`. Expected: FAIL only in the new suite.
- [ ] **Step 3:** Fix gaps found; `pnpm api:generate`; commit the generated client.
- [ ] **Step 4:** Run `pnpm --filter @ge/server test:int` and `pnpm api:check` (after commit). Expected: all PASS (≥ 120 tests).
- [ ] **Step 5:** Commit `#4: generate front desk API client and isolation tests`.

### Task 9: Staff shell, local-time helpers, customers and vehicles screens

**Files:**
- Create: `apps/staff/src/time/local-time.ts` (+ test), `apps/staff/src/front-desk/customers/{customers-page.tsx,customer-form.tsx,customer-detail.tsx,vehicle-form.tsx,duplicate-hints.tsx}`, `apps/staff/src/routes/{customers.tsx,customer-detail.tsx}`, tests next to each.
- Modify: `apps/staff/src/layout/shell.tsx` (nav entries Appointments, Customers & vehicles, Visits by permission: `appointment.read`, `customer.read`, `visit.read`), `apps/staff/src/app/router.tsx`, `packages/i18n/src/locales/{tr,en,es}/common.json`.

**Interfaces:**
- `localDateTimeToUtc(date: string /* YYYY-MM-DD */, time: string /* HH:mm */, zone?: string): string` returns an ISO UTC instant with `Z`; the device zone is the default, `zone` is for tests.
- `localDayRangeUtc(date: string, zone?: string): { from: string; to: string }` half-open range of that local day.

- [ ] **Step 1: Write failing tests:**
  - `local-time.test.ts`, table-driven with `Europe/Istanbul` and `Europe/Madrid`/`America/New_York`: spring-forward (gap) and fall-back (repeated hour) inputs return a valid instant; the day range lengths are 23 h and 25 h on those days and 24 h otherwise; `to` of one day equals `from` of the next.
  - `customers-page.test.tsx`: searching shows hits and duplicate hints on create (never blocks); organization form requires a primary contact; vehicle form shows a VIN warning but still saves; nav hides entries without permission; i18n key-parity test stays green.
- [ ] **Step 2:** Run `rtk pnpm --filter @ge/staff test`. Expected: FAIL.
- [ ] **Step 3:** Implement helpers via `Intl.DateTimeFormat` offset search; build screens with `@ge/ui` fields; add TR/EN/ES keys.
- [ ] **Step 4:** Run staff tests and `pnpm --filter @ge/e2e test:visual`. Expected: PASS (visual 4 tests).
- [ ] **Step 5:** Commit `#4: add customers and vehicles screens`.

### Task 10: Appointments screens

**Files:**
- Create: `apps/staff/src/front-desk/appointments/{appointments-page.tsx,appointment-form.tsx,use-appointments.ts}`, `apps/staff/src/routes/appointments.tsx`, tests.
- Modify: router, locale files.

- [ ] **Step 1: Write failing tests:** the day list requests the UTC range from `localDayRangeUtc`; the form converts the chosen local date/time with `localDateTimeToUtc` and sends only `scheduledAt`; the device time-zone label is shown; cancel requires a reason; `409 version_conflict` shows the reload message; `403 wrong_location` shows the switch-location message; create/cancel hidden without permission.
- [ ] **Step 2:** Run `rtk pnpm --filter @ge/staff test`. Expected: FAIL.
- [ ] **Step 3:** Implement with TanStack Query (mutations `gcTime: 0`).
- [ ] **Step 4:** Run tests + visual. Expected: PASS.
- [ ] **Step 5:** Commit `#4: add appointments screens`.

### Task 11: Intake wizard

**Files:**
- Create: `apps/staff/src/front-desk/intake/{intake-wizard.tsx,step-customer.tsx,step-vehicle.tsx,step-handover.tsx}`, `apps/staff/src/routes/intake.tsx`, tests.
- Modify: appointment list (Receive action), router, locale files.

- [ ] **Step 1: Write failing tests:** starting from an appointment pre-fills customer/vehicle and sends `appointmentId`; walk-in path creates/selects customer, then vehicle, then handover; odometer step requires a value or an unavailable reason; `customer_not_current` offers the change-primary-customer action; national ID field is write-only; double-click on submit sends one request; success navigates to the visit detail.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement the three-step wizard with distinct keys per step.
- [ ] **Step 4:** Run tests + visual. Expected: PASS.
- [ ] **Step 5:** Commit `#4: add intake wizard`.

### Task 12: Visit list/detail and history cards

**Files:**
- Create: `apps/staff/src/front-desk/visits/{visits-page.tsx,visit-detail.tsx}`, `apps/staff/src/front-desk/history/{history-card.tsx,event-label.ts}`, routes `visits.tsx`, `visit-detail.tsx`, tests.
- Modify: customer detail (history card), router, locale files.

- [ ] **Step 1: Write failing tests:** visit list filters by status and range; detail shows masked national ID only and the timeline with localised `event_code` labels (every event code has TR/EN/ES text); unknown event codes render a safe fallback; history card hidden without `history.read`; timestamps shown in device-local time.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run tests + visual. Expected: PASS.
- [ ] **Step 5:** Commit `#4: add visit screens and history cards`.

### Task 13: End-to-end flow and documentation closure

**Files:**
- Create: `e2e/tests/front-desk.spec.ts`.
- Modify: `e2e/tests/visual.spec.ts` (front-desk tokens), `docs/PLAN.md` (slice 2 acceptance), `docs/FLOWS.md`, `docs/ERD.md`, `docs/WORKFLOW.md`, `README.md`.

- [ ] **Step 1: Write the failing e2e** (desktop only; skip mobile via `test.skip(({ isMobile }) => isMobile, …)` like identity.spec): tenant admin and Reception user are created through the stack helpers; Reception creates a customer and a vehicle, books an appointment for tomorrow at 10:00 device time, receives it through the wizard, sees the visit detail with masked ID, then opens customer and vehicle history.
- [ ] **Step 2:** Run `rtk pnpm --filter @ge/e2e test`. Expected: FAIL before the stack serves the routes, then fix gaps.
- [ ] **Step 3:** Update docs (acceptance link to tests, FLOWS status codes, README feature list).
- [ ] **Step 4:** Run everything: `pnpm lint && pnpm run typecheck && pnpm test && pnpm --filter @ge/server test:int && pnpm --filter @ge/e2e test && pnpm --filter @ge/e2e test:visual && pnpm format:check && pnpm api:check` and `drizzle-kit check`. Expected: all PASS; only `proxy` publishes ports.
- [ ] **Step 5:** Commit `#4: add front desk end-to-end tests and close slice 2 docs`.

---

## Self-review

- **Spec coverage:** customers/duplicates → T3; vehicles/VIN/primary/locked → T4; appointments (UTC, range) → T5; intake/handover/conversion → T6; history/timeline → T7; audit triggers + RLS → T1; isolation/client → T8; PWA screens, DST helpers → T9–T12; e2e/docs → T13. Non-goals (photos, closure, amendments, merging) have no task.
- **Type consistency:** `HistoryWriter.record` (T5) is reused in T6; contract names from T2 are used in T3–T7; `localDateTimeToUtc`/`localDayRangeUtc` (T9) are used in T10.

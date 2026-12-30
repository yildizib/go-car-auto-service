# Database design

Status: V1 physical design baseline for PostgreSQL. The diagrams and rules below are one design; migrations must implement both. No schema is deployed yet.

## Conventions and tenant boundary

- Use UUID primary keys. Every tenant business table has `tenant_id`, `created_at`, and tenant-scoped foreign keys. Mutable tables also have `updated_at` and `version BIGINT`; append-only event tables do not. The server application clock supplies automatic timestamps in UTC; ordinary action requests contain no client event time. Persist instants as `timestamptz`; APIs return UTC ISO 8601 timestamps with an explicit `Z`, and apps display them in the device's local time. `LOCATION.time_zone` is a required IANA zone kept as location data; V1 does no time-zone conversion on the server.
- Appointment input is a UTC instant: the app converts the chosen device-local date and time before sending, and the server stores it in `scheduled_at` unchanged. An appointment-day list is requested as a half-open UTC range computed by the app from the device's local day. Audit ordering and expiry checks use UTC instants. No business flow needs server-side zone conversion.
- The shared database uses row-level security (RLS) on every tenant table. Every application query, including reads, runs in a transaction that sets `app.tenant_id`, `app.user_id`, and `app.request_id` with transaction-local `set_config`. The application database role cannot bypass RLS. All tenant-to-tenant-table references use composite `(tenant_id, id)` foreign keys; no cross-tenant reference can be inserted.
- Platform identity and authentication tables are global. Tenant-specific audit rows have `tenant_id`; platform login/security events may have no tenant. A platform support session is bound to one tenant, reason, and expiry, uses read-only access, and logs each read. Tenant provisioning is a separate privileged action from support access.
- Status values are enums/check constraints, not arbitrary text in the actual migration. Domain writes use transactions and optimistic `version` checks. An outdated write returns `409 Conflict`.

## A. Tenant, identity, permissions, and support

```mermaid
erDiagram
  TENANT ||--o{ LOCATION : contains
  TENANT ||--o{ TENANT_MEMBERSHIP : has
  APP_USER ||--o{ TENANT_MEMBERSHIP : joins
  APP_USER ||--o{ AUTH_SESSION : opens
  APP_USER ||--o| PLATFORM_ADMIN : may_be
  TENANT_MEMBERSHIP ||--o{ MEMBERSHIP_LOCATION : assigned
  LOCATION ||--o{ MEMBERSHIP_LOCATION : allows
  TENANT ||--o{ TENANT_ROLE : defines
  TENANT_MEMBERSHIP ||--o{ MEMBERSHIP_ROLE : receives
  TENANT_ROLE ||--o{ MEMBERSHIP_ROLE : granted
  TENANT_ROLE ||--o{ ROLE_PERMISSION : contains
  PERMISSION_DEFINITION ||--o{ ROLE_PERMISSION : selected
  PLATFORM_ADMIN ||--o{ SUPPORT_SESSION : starts
  TENANT ||--o{ SUPPORT_SESSION : inspected

  TENANT {
    uuid id PK
    text name
    text status
    text default_locale
  }
  LOCATION {
    uuid id PK
    uuid tenant_id FK
    text name
    text time_zone
    text status
  }
  APP_USER {
    uuid id PK
    text login_name UK
    text password_hash
    boolean must_change_password
    timestamptz temp_password_expires_at
    int failed_login_count
    text status
  }
  AUTH_SESSION {
    uuid id PK
    uuid user_id FK
    text audience
    uuid family_id
    uuid active_tenant_id FK
    uuid membership_id
    uuid active_location_id
    text refresh_token_hash UK
    timestamptz expires_at
    timestamptz revoked_at
    timestamptz replaced_at
    timestamptz last_used_at
  }
  TENANT_MEMBERSHIP {
    uuid id PK
    uuid tenant_id FK
    uuid user_id FK
    text display_name
    text status
  }
  MEMBERSHIP_LOCATION {
    uuid tenant_id FK
    uuid membership_id FK
    uuid location_id FK
  }
  TENANT_ROLE {
    uuid id PK
    uuid tenant_id FK
    text name
    boolean protected_admin
    text status
  }
  MEMBERSHIP_ROLE {
    uuid tenant_id FK
    uuid membership_id FK
    uuid role_id FK
  }
  PERMISSION_DEFINITION {
    text permission_key PK
    text description
  }
  ROLE_PERMISSION {
    uuid tenant_id FK
    uuid role_id FK
    text permission_key FK
  }
  PLATFORM_ADMIN {
    uuid user_id PK
    text status
    bytea totp_secret_enc
    bigint totp_last_step
  }
  SUPPORT_SESSION {
    uuid id PK
    uuid tenant_id FK
    uuid platform_user_id FK
    text reason
    timestamptz created_at
    timestamptz expires_at
    timestamptz ended_at
  }
```

The fixed V1 permission catalog is:

| Group | Permission keys |
| --- | --- |
| Appointment | `appointment.read`, `appointment.create`, `appointment.update`, `appointment.cancel` |
| Customer | `customer.read`, `customer.create`, `customer.update` |
| Vehicle | `vehicle.read`, `vehicle.create`, `vehicle.update_open`, `vehicle.amend_delivered` |
| Visit | `visit.read`, `visit.create`, `visit.update_open`, `visit.close`, `visit.cancel`, `visit.amend_closed` |
| Work | `checklist.apply`, `checklist.update`, `operation.create`, `operation.update_open`, `operation.void_open`, `media.add`, `media.void_open`, `history.read` |
| Tenant administration | `template.manage`, `user.manage`, `role.manage`, `location.manage`, `tenant.settings`, `audit.read` |

Reception and Technician initially receive the same operational keys: appointment, customer, pre-delivery vehicle, open visit, checklist, operation, media, and history. Chief adds visit close/cancel. The protected Tenant Admin role gets every tenant key. Tenant Admin may edit other roles, including granting a Chief permission elsewhere; authorization uses permission keys and object/location policies, never a role name. Platform rights are not grantable through `ROLE_PERMISSION`.

Database roles: `ge_owner` owns the schema and runs migrations; `ge_app` is the API's runtime role (`NOINHERIT`, `NOBYPASSRLS`); `ge_platform` is a `NOLOGIN`, `NOBYPASSRLS` role granted to `ge_app`. Platform transactions run `SET LOCAL ROLE ge_platform`, and only that role has the cross-tenant `platform_all` policies. `AUTH_SESSION`, `APP_USER`, `PLATFORM_ADMIN` and `PERMISSION_DEFINITION` are global (no RLS); `AUTH_SESSION` names its tenant column `active_tenant_id` so it is not mistaken for a tenant table, and authorization re-checks the membership in a tenant transaction. Before a tenant is chosen, a user may read only their own `TENANT_MEMBERSHIP` rows (and the tenants, locations and location assignments they reach) through `app.user_id`. `ge_app` cannot write `PERMISSION_DEFINITION`; the catalog is seeded by migration.

Constraints: unique `lower(APP_USER.login_name)`; unique `(tenant_id, user_id)` membership; unique role and location membership pairs; unique `(tenant_id, role_id, permission_key)`; only one protected Admin role per tenant. Deactivating the last active membership with the protected Admin role, deleting that role, or removing its required permissions is rejected within a locked transaction. Temporary passwords expire and force a password change; refresh tokens are stored as hashes and can be revoked.

## B. Customers, vehicles, appointments, visits, and handovers

```mermaid
erDiagram
  TENANT ||--o{ CUSTOMER : owns
  CUSTOMER ||--o{ CUSTOMER_CONTACT : has
  CUSTOMER ||--o{ VEHICLE_CUSTOMER : linked
  VEHICLE ||--o{ VEHICLE_CUSTOMER : linked
  LOCATION ||--o{ APPOINTMENT : schedules
  CUSTOMER o|--o{ APPOINTMENT : may_match
  VEHICLE o|--o{ APPOINTMENT : may_match
  CUSTOMER ||--o{ SERVICE_VISIT : attends
  VEHICLE ||--o{ SERVICE_VISIT : serviced
  LOCATION ||--o{ SERVICE_VISIT : hosts
  APPOINTMENT o|--o| SERVICE_VISIT : converts
  SERVICE_VISIT o|--o{ SERVICE_VISIT : continues_at_other_location
  SERVICE_VISIT ||--o{ VISIT_HANDOVER : records

  CUSTOMER {
    uuid id PK
    uuid tenant_id FK
    text kind
    text first_name
    text last_name
    text organization_name
    text phone
    text email
    text tax_id
    text status
  }
  CUSTOMER_CONTACT {
    uuid id PK
    uuid tenant_id FK
    uuid customer_id FK
    text full_name
    text phone
    text email
    boolean is_primary
  }
  VEHICLE {
    uuid id PK
    uuid tenant_id FK
    text plate
    text plate_country
    text normalized_plate
    text vin
    text make
    text model
    text status
  }
  VEHICLE_CUSTOMER {
    uuid id PK
    uuid tenant_id FK
    uuid vehicle_id FK
    uuid customer_id FK
    timestamptz valid_from
    timestamptz valid_to
    uuid changed_by FK
  }
  APPOINTMENT {
    uuid id PK
    uuid tenant_id FK
    uuid location_id FK
    uuid customer_id FK
    uuid vehicle_id FK
    text contact_name
    text contact_phone
    text plate_hint
    timestamptz scheduled_at
    text reason
    text status
  }
  SERVICE_VISIT {
    uuid id PK
    uuid tenant_id FK
    uuid location_id FK
    uuid customer_id FK
    uuid vehicle_id FK
    uuid appointment_id FK
    uuid previous_visit_id FK
    text customer_name_snapshot
    text plate_snapshot
    int odometer_km
    text odometer_unavailable_reason
    text complaint
    text result_summary
    text pending_items_reason
    text cancellation_reason
    text transfer_reason
    text status
    timestamptz opened_at
    timestamptz closed_at
  }
  VISIT_HANDOVER {
    uuid id PK
    uuid tenant_id FK
    uuid visit_id FK
    text kind
    text person_name
    text person_phone
    text national_id
    text email
    uuid staff_user_id FK
    timestamptz occurred_at
  }
```

`CUSTOMER.kind` is `person` or `organization`. Person name/phone are required for a person. Organization name and exactly one active primary `CUSTOMER_CONTACT` with name/phone are required for an organization. Tax number and email are optional. A customer is a service account, not necessarily the individual who hands over the vehicle.

`VEHICLE_CUSTOMER` is effective-dated. A partial unique index permits only one row with `valid_to IS NULL` per `(tenant_id, vehicle_id)`. Historical relationships remain. Plate is required, indexed but not unique, and can represent foreign registrations. VIN, when present, is unique per tenant after normalization; an absent VIN produces a UI warning. Vehicle master changes after the first delivered visit require an amendment.

`APPOINTMENT.customer_id` and `vehicle_id` are nullable until intake. Its status is `scheduled`, `canceled`, or `converted`. `scheduled_at` is the UTC instant sent by the app and stored unchanged; the API returns it in UTC and apps display it in the device's local time. A unique non-null `SERVICE_VISIT.appointment_id` prevents double conversion. Visit status is `open`, `closed`, or `canceled`. Its tenant, location, customer, and vehicle are required; the customer must be the vehicle's current primary customer when the visit opens. Location is immutable. `previous_visit_id` and `transfer_reason` link a new visit after a documented closure at another location. A database CHECK (`service_visit_closure_fields`) ties the closure columns to the status: `open` has none of `closed_at`, `result_summary`, `pending_items_reason`, `cancellation_reason`; `closed` requires `closed_at` and a non-blank `result_summary`; `canceled` requires a non-blank `cancellation_reason`. A trigger rejects every update of a visit that is no longer `open` (amendments relax this in a later slice). `pending_items_reason` is required when closing with pending checklist items; `cancellation_reason` is required when canceling. `VISIT_HANDOVER.kind` is `dropoff` or `pickup`, unique per visit/kind. Drop-off name/phone and pickup name are required; staff and occurrence time are server-derived. National ID is optional and protected as sensitive data. Odometer is nonnegative or has an unavailable reason.

**Slice 2 implementation notes (migrations `0003_front_desk`, `0004_front_desk_rls_audit`).** `customer` and `vehicle` carry a server-derived `search_text` (Turkish-case and diacritic fold) and `vehicle.normalized_plate` (upper-case letters and digits, `İ`/`ı` → `I`); `normalized_vin` is unique per tenant only when present. `customer_contact.phone_digits` supports digits-only phone search. Partial unique indexes enforce one open `vehicle_customer` per vehicle, one primary contact per customer and one visit per appointment; `service_visit` has a check that exactly one of `odometer_km` / `odometer_unavailable_reason` is set. `visit_handover` and `record_history` are append-only (`UPDATE`/`DELETE` revoked). A single trigger function `audit_row_change()` writes the technical `audit_event` row for every insert, update and delete on the seven mutable and handover tables, reading `app.user_id` and `app.request_id`; the national ID is removed from audit payloads.

## C. Templates, operations, parts, media, and OCR provenance

```mermaid
erDiagram
  TENANT ||--o{ CHECKLIST_TEMPLATE : owns
  CHECKLIST_TEMPLATE ||--o{ TEMPLATE_REVISION : versions
  TEMPLATE_REVISION ||--o{ TEMPLATE_ITEM : contains
  SERVICE_VISIT ||--o{ SERVICE_OPERATION : contains
  TEMPLATE_REVISION o|--o{ SERVICE_OPERATION : selected_for
  SERVICE_OPERATION ||--o{ OPERATION_CHECKLIST_ITEM : tracks
  TEMPLATE_ITEM o|--o{ OPERATION_CHECKLIST_ITEM : source_of
  SERVICE_OPERATION ||--o{ OPERATION_PART : records
  SERVICE_VISIT ||--o{ VISIT_MEDIA : contains
  SERVICE_OPERATION o|--o{ VISIT_MEDIA : may_attach
  MEDIA_ASSET ||--o{ VISIT_MEDIA : linked
  SERVICE_VISIT ||--o{ INTAKE_CAPTURE : records
  MEDIA_ASSET o|--o{ INTAKE_CAPTURE : source

  CHECKLIST_TEMPLATE {
    uuid id PK
    uuid tenant_id FK
    text code
    text normalized_code
    text status
    bigint version
  }
  TEMPLATE_REVISION {
    uuid id PK
    uuid tenant_id FK
    uuid template_id FK
    int revision_no
    text title_tr
    text title_en
    text title_es
    int suggest_at_km
    timestamptz published_at
    uuid published_by_membership_id FK
    bigint version
  }
  TEMPLATE_ITEM {
    uuid id PK
    uuid tenant_id FK
    uuid revision_id FK
    int sort_order
    text label_tr
    text label_en
    text label_es
  }
  SERVICE_OPERATION {
    uuid id PK
    uuid tenant_id FK
    uuid visit_id FK
    uuid template_revision_id FK
    text kind
    text title
    text title_tr
    text title_en
    text title_es
    text note
    uuid created_by_membership_id FK
    timestamptz created_at
    timestamptz voided_at
    uuid voided_by_membership_id FK
    bigint version
  }
  OPERATION_CHECKLIST_ITEM {
    uuid id PK
    uuid tenant_id FK
    uuid operation_id FK
    uuid template_item_id FK
    int sort_order
    text label_tr
    text label_en
    text label_es
    text status
    text not_applicable_reason
    uuid updated_by_membership_id FK
    timestamptz updated_at
    bigint version
  }
  OPERATION_PART {
    uuid id PK
    uuid tenant_id FK
    uuid operation_id FK
    text part_name
    text part_code
    numeric quantity
    uuid added_by_membership_id FK
    timestamptz created_at
    timestamptz voided_at
    uuid voided_by_membership_id FK
    bigint version
  }
  MEDIA_ASSET {
    uuid id PK
    uuid tenant_id FK
    text storage_key
    text mime_type
    bigint size_bytes
    text sha256
    text status
    uuid uploaded_by_membership_id FK
    timestamptz created_at
  }
  VISIT_MEDIA {
    uuid id PK
    uuid tenant_id FK
    uuid visit_id FK
    uuid operation_id FK
    uuid asset_id FK
    text purpose
    uuid linked_by_membership_id FK
    timestamptz created_at
    timestamptz voided_at
    uuid voided_by_membership_id FK
    text void_reason
  }
  INTAKE_CAPTURE {
    uuid id PK
    uuid tenant_id FK
    uuid visit_id FK
    uuid asset_id FK
    text field_name
    text ocr_candidate
    text confirmed_value
    text decision
    uuid confirmed_by FK
    timestamptz confirmed_at
  }
```

Template rules (slice 3a): `CHECKLIST_TEMPLATE.code` is typed by the admin, never changes, and is unique per tenant through `normalized_code` (the folded form). `status` is `active` or `archived`. A revision with `published_at` null is a **draft**; a partial unique index allows one draft per template, and `(template_id, revision_no)` is unique. A draft may hold incomplete text; publishing requires all three titles, all item labels and at least one item. `suggest_at_km` is null or greater than zero. Once `published_at` is set the revision and its `TEMPLATE_ITEM` rows are frozen by database triggers (`template_revision_freeze`, `template_item_freeze`), so not even the application role can change them; only a draft and its items can be deleted, and services delete items before the revision. The three tables carry forced RLS and `audit_row_change()` triggers.

`SERVICE_OPERATION.kind` is `maintenance` or `free`; a database trigger rejects every insert, update and delete on operations, checklist items and parts once the visit is not `open`. Maintenance requires a published `TEMPLATE_REVISION`; free work requires a title and at least one note or image. Applying a revision copies its item labels into `OPERATION_CHECKLIST_ITEM`; later template edits cannot change a historical visit. Checklist states are `pending`, `done`, `not_applicable`; the last state requires a reason. Every item mutation updates its actor/time and adds timeline/audit events. Parts belong to operations, not individual checklist items. `OPERATION_PART.quantity > 0`; no stock or pricing relationships exist.

`MEDIA_ASSET` contains only metadata and a private storage key, never a public path. `VISIT_MEDIA` links it to intake or an operation; an operation link must point to the same visit. Uploaded files are validated, stored under opaque keys, and reconciled against DB metadata so failed writes do not leave permanent orphan files. `INTAKE_CAPTURE` stores manual/confirmed/corrected OCR outcomes; `ocr_candidate` and `asset_id` may be null for manual entry. The confirmed value is what updates the actual vehicle/visit field.

Intake capture rules (slice 4a, migration 0012): `INTAKE_CAPTURE.field_name` is `plate`, `vin` or `odometer`, `decision` is `manual`, `confirmed` or `corrected`, and a CHECK ties them together (`manual` has no candidate, `confirmed` has a candidate equal to the confirmed value, `corrected` has a candidate that differs). `(visit_id, field_name)` is unique, so each field is recorded once per visit. `asset_id` points at the intake photo and may be null (no `media.add`, or a manual entry). The table carries forced RLS, the generic `audit_row_change()` trigger (`intake_capture.insert`) and the same open-visit lock trigger as operations and media links. Plate and VIN values and candidates are stored normalized; the server derives `decision` itself.

Media rules (slice 3d, migration 0010): `MEDIA_ASSET` rows are insert-only (a trigger rejects update and delete), `status` is `stored`, the mime type is one of `image/jpeg`, `image/png`, `image/webp`, `image/heic`, `image/heif`, `size_bytes > 0`, `sha256` is 64 lowercase hex characters, and `(tenant_id, storage_key)` is unique. The key is server generated (`<tenantId>/<yyyy>/<mm>/<assetId>`). `VISIT_MEDIA.purpose` is `intake` (no operation) or `operation` (operation set); a composite foreign key `(tenant_id, visit_id, operation_id)` keeps the operation inside the same visit. Voiding sets `voided_at`, `voided_by_membership_id` and a non-blank `void_reason` together; links are never deleted. The same open-visit lock trigger as for operations rejects any insert, update or delete of a link once the visit is not `open`.

## D. Human history, amendments, and technical audit

```mermaid
erDiagram
  TENANT ||--o{ RECORD_HISTORY : owns
  TENANT ||--o{ RECORD_AMENDMENT : owns
  TENANT o|--o{ AUDIT_EVENT : scopes
  APP_USER ||--o{ RECORD_HISTORY : acts
  APP_USER ||--o{ RECORD_AMENDMENT : amends
  APP_USER ||--o{ AUDIT_EVENT : causes
  SERVICE_VISIT o|--o{ RECORD_HISTORY : timeline
  SERVICE_VISIT o|--o{ RECORD_AMENDMENT : amended
  VEHICLE o|--o{ RECORD_AMENDMENT : amended
  SUPPORT_SESSION o|--o{ AUDIT_EVENT : produces

  RECORD_HISTORY {
    uuid id PK
    uuid tenant_id FK
    uuid visit_id FK
    uuid location_id FK
    text subject_type
    uuid subject_id
    text event_code
    jsonb event_data
    uuid actor_user_id FK
    text actor_name_snapshot
    uuid request_id
    timestamptz occurred_at
  }
  RECORD_AMENDMENT {
    uuid id PK
    uuid tenant_id FK
    uuid visit_id FK
    uuid vehicle_id FK
    jsonb before_data
    jsonb after_data
    text reason
    uuid actor_user_id FK
    timestamptz occurred_at
  }
  AUDIT_EVENT {
    uuid id PK
    uuid tenant_id FK
    uuid location_id FK
    uuid actor_user_id FK
    uuid support_session_id FK
    text action
    text subject_type
    uuid subject_id
    jsonb before_data
    jsonb after_data
    text reason
    uuid request_id
    timestamptz occurred_at
  }
```

`RECORD_HISTORY` is a human-readable, localized event stream for business records. It stores an actor name snapshot so deactivation or renaming does not erase historical meaning. `subject_type`/`subject_id` identify the affected record; `visit_id` also groups events into a visit timeline. `RECORD_AMENDMENT` has exactly one of `visit_id` or `vehicle_id` (`record_amendment_subject_ck`) and a non-blank reason (`record_amendment_reason_ck`); it is indexed by `(tenant_id, visit_id)` and `(tenant_id, vehicle_id)`. Amendments add the timeline event codes `visit.amended` and `vehicle.amended`; the audit view adds the index `(tenant_id, subject_type, subject_id, occurred_at)`. Before/after values are kept; historical values are not overwritten without an amendment event.

`AUDIT_EVENT` is a separate append-only technical record. Database audit triggers cover INSERT/UPDATE/DELETE on tenant business tables using transaction-local actor, tenant, request, and reason context. Login events, permission changes, platform provisioning, and support reads are logged by their application workflows. Passwords, tokens, and other secrets are never copied into audit JSON. Sensitive identity fields are masked in ordinary UI and restricted in audit views. The app role cannot update/delete history, amendments, or audit events. `AUDIT_EVENT.tenant_id` is NULL for platform and pre-tenant events; the app role may insert such rows but cannot read them, only `ge_platform` can. A business mutation and its timeline/audit writes commit or roll back together.

**Slice 4b-1 support session rules (migration `0013_support_session_constraints`).** A support session is active while `ended_at is null and expires_at > now()` (database clock). Constraint `support_session_end_after_start` requires `ended_at >= created_at`; index `support_session_platform_user_idx (platform_user_id, created_at desc)` serves the admin's own list. No partial "active" index exists: the per-admin limit of three active sessions is enforced in the service under `pg_advisory_xact_lock(hashtext('support:<admin id>'))`. `AUDIT_EVENT.support_session_id` is set on `support.session.started`, `support.session.ended`, `support.read` and `support.read.denied` rows.

## Indexes, migration order, and verification

- Unique: global login name; tenant/user membership; tenant role name; membership-role and membership-location pairs; role-permission pair; template code and revision number; non-null appointment-to-visit link; visit/handover kind; current vehicle-customer association; non-null normalized VIN within a tenant.
- Search: `(tenant_id, normalized_plate)`, customer name/phone within tenant, `(tenant_id, location_id, scheduled_at)` for appointments, `(tenant_id, location_id, status, opened_at)` for visits, `(tenant_id, visit_id, occurred_at)` for history, and `(tenant_id, occurred_at, action)` for audit. Add text-search indexes only when pilot queries justify them.
- Migrate in order: tenant/identity/permission definitions; customer/vehicle; appointment/visit/handover; templates/operations/media; history/amendment/audit; RLS policies, triggers, indexes. Each migration has an upgrade path and a tested rollback or forward-fix procedure.
- Integration tests must use at least two tenants and two locations (the second with a different time-zone setting). Try guessed IDs and direct repository calls across tenant boundaries, wrong-location writes, last-admin removal, concurrent version conflicts, amendment restrictions, and audit/timeline atomic rollback. Verify server-clock UTC automatic timestamps despite an incorrect device clock; UTC API output and device-local display; appointment instants stored and returned as UTC; and appointment-day range queries over UTC instants. Restore a database and its media from backup before a production release.

PostgreSQL `timestamptz` represents an instant and does not retain its input zone; that is why every instant in V1 is UTC. See the [PostgreSQL date/time documentation](https://www.postgresql.org/docs/current/datatype-datetime.html).

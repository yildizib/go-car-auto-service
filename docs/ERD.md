# Database design

Status: V1 physical design baseline for PostgreSQL. The diagrams and rules below are one design; migrations must implement both. No schema is deployed yet.

## Conventions and tenant boundary

- Use UUID primary keys except the fixed permission catalog and composite join keys. Every tenant-owned table has `tenant_id` and tenant-scoped foreign keys; global identity, actor, permission, and session tables and the `TENANT` root do not. The diagrams list lifecycle columns explicitly. Every mutable row has non-null, immutable `created_at`/`created_by`; nullable `updated_at`/`updated_by` are set together on its first and subsequent updates. Eligible soft-deletable rows also have nullable `deleted_at`/`deleted_by`, set together on deletion and cleared together on restoration. Database checks require each nullable time/actor pair to be either both null or both non-null, and updates cannot change creation metadata. `ACTOR` identifies a tenant user, platform administrator, or system process so the same `*_by` columns can be foreign keys. Immutable catalog and audit rows have only creation metadata, and the seeded system actor is a bootstrap exception. The server application clock supplies automatic timestamps in UTC; ordinary action requests contain no client event time. Persist instants as `timestamptz`; APIs return UTC ISO 8601 timestamps with an explicit `Z`, and apps display them in the device's local time.
- The appointment request supplies its selected date/time as an ISO 8601 timestamp with an explicit UTC offset, for example `2026-11-26T11:30:00+03:00`. Server code validates the input and converts it to a UTC instant in `APPOINTMENT.scheduled_at`. The database stores no separate local timestamp, offset, or zone ID. Later reads return `scheduled_at` in UTC; the app renders it in the device's local time. `created_at` and `updated_at` remain independent server-generated UTC instants. Audit ordering and expiry checks use UTC instants.
- The shared database uses row-level security (RLS) on every tenant table. Every tenant-scoped application query, including reads, runs in a transaction that sets `app.tenant_id`, `app.actor_id`, and `app.request_id` with `SET LOCAL`; writes also provide an action code, any mandatory reason, and one server-generated UTC event instant. The same instant supplies lifecycle and audit times for that business action. Global platform authentication and provisioning use a separate authorized path. The tenant application database role cannot bypass RLS. All tenant-to-tenant-table references use composite `(tenant_id, id)` foreign keys; no cross-tenant reference can be inserted. Ordinary tenant writes verify that a user actor belongs to the target tenant; the actor and timestamp pairs are never accepted from a client.
- Platform identity and authentication tables are global. Tenant-specific audit rows have `tenant_id`; platform login/security events may have no tenant. A platform support session is bound to one tenant, reason, and expiry, uses read-only access, and logs each read. Tenant provisioning is a separate privileged action from support access.
- Status values are enums/check constraints, not arbitrary text in the actual migration. Domain writes use transactions and optimistic `version` checks. An outdated write returns `409 Conflict`. Soft deletion applies only to eligible master data, unconverted erroneous appointments, draft templates, and open-visit operations/parts/media links. Ordinary reads exclude `deleted_at IS NOT NULL`; trash reads require a separate tenant permission. A restore checks current uniqueness, location, and business constraints before clearing deletion metadata. Cancellation, deactivation, revocation, and closed-visit history are not soft deletion.
- `ACTOR.kind` is `tenant_user`, `platform_admin`, or `system`, with exactly one of `app_user_id`, `platform_admin_id`, and `system_key` populated; each non-null identity/key is unique. Actor rows remain stable when an account is deactivated and are not exposed as a cross-tenant directory. The system actor is seeded before other rows; its initial insertion is the sole creator-metadata bootstrap exception. `MEMBERSHIP_ROLE`, `MEMBERSHIP_LOCATION`, and `ROLE_PERMISSION` use deletion metadata to revoke a grant without losing its row; they are not general trash items, and a regrant is a permission-checked restore with an audit event. This also keeps their composite keys stable across grant/revoke cycles.

## A. Tenant, identity, permissions, and support

```mermaid
erDiagram
  TENANT ||--o{ LOCATION : contains
  TENANT ||--o{ TENANT_MEMBERSHIP : has
  APP_USER ||--o{ TENANT_MEMBERSHIP : joins
  APP_USER ||--o{ AUTH_SESSION : opens
  APP_USER o|--o| ACTOR : represented_by
  PLATFORM_ADMIN o|--o| ACTOR : represented_by
  PLATFORM_ADMIN ||--o{ PLATFORM_SESSION : opens
  TENANT_MEMBERSHIP ||--o{ MEMBERSHIP_LOCATION : assigned
  LOCATION ||--o{ MEMBERSHIP_LOCATION : allows
  TENANT ||--o{ TENANT_ROLE : defines
  TENANT_MEMBERSHIP ||--o{ MEMBERSHIP_ROLE : receives
  TENANT_ROLE ||--o{ MEMBERSHIP_ROLE : granted
  TENANT_ROLE ||--o{ ROLE_PERMISSION : contains
  PERMISSION_DEFINITION ||--o{ ROLE_PERMISSION : selected
  PLATFORM_ADMIN ||--o{ SUPPORT_SESSION : starts
  TENANT ||--o{ SUPPORT_SESSION : inspected

  ACTOR {
    uuid id PK
    text kind
    uuid app_user_id FK
    uuid platform_admin_id FK
    text system_key
    timestamptz created_at
  }

  TENANT {
    uuid id PK
    text name
    text status
    text default_locale
    bigint version
    timestamptz created_at
    uuid created_by FK
    timestamptz updated_at
    uuid updated_by FK
  }
  LOCATION {
    uuid id PK
    uuid tenant_id FK
    text name
    text status
    bigint version
    timestamptz created_at
    uuid created_by FK
    timestamptz updated_at
    uuid updated_by FK
  }
  APP_USER {
    uuid id PK
    text login_name UK
    text password_hash
    boolean must_change_password
    timestamptz temp_password_expires_at
    text status
    bigint version
    timestamptz created_at
    uuid created_by FK
    timestamptz updated_at
    uuid updated_by FK
  }
  AUTH_SESSION {
    uuid id PK
    uuid user_id FK
    text refresh_token_hash
    timestamptz expires_at
    timestamptz revoked_at
    bigint version
    timestamptz created_at
    uuid created_by FK
    timestamptz updated_at
    uuid updated_by FK
  }
  TENANT_MEMBERSHIP {
    uuid id PK
    uuid tenant_id FK
    uuid user_id FK
    text display_name
    text status
    bigint version
    timestamptz created_at
    uuid created_by FK
    timestamptz updated_at
    uuid updated_by FK
  }
  MEMBERSHIP_LOCATION {
    uuid tenant_id FK
    uuid membership_id FK
    uuid location_id FK
    bigint version
    timestamptz created_at
    uuid created_by FK
    timestamptz updated_at
    uuid updated_by FK
    timestamptz deleted_at
    uuid deleted_by FK
  }
  TENANT_ROLE {
    uuid id PK
    uuid tenant_id FK
    text name
    boolean protected_admin
    text status
    bigint version
    timestamptz created_at
    uuid created_by FK
    timestamptz updated_at
    uuid updated_by FK
    timestamptz deleted_at
    uuid deleted_by FK
  }
  MEMBERSHIP_ROLE {
    uuid tenant_id FK
    uuid membership_id FK
    uuid role_id FK
    bigint version
    timestamptz created_at
    uuid created_by FK
    timestamptz updated_at
    uuid updated_by FK
    timestamptz deleted_at
    uuid deleted_by FK
  }
  PERMISSION_DEFINITION {
    text permission_key PK
    text description
    timestamptz created_at
    uuid created_by FK
  }
  ROLE_PERMISSION {
    uuid tenant_id FK
    uuid role_id FK
    text permission_key FK
    bigint version
    timestamptz created_at
    uuid created_by FK
    timestamptz updated_at
    uuid updated_by FK
    timestamptz deleted_at
    uuid deleted_by FK
  }
  PLATFORM_ADMIN {
    uuid id PK
    text login_name UK
    text password_hash
    text status
    bigint version
    timestamptz created_at
    uuid created_by FK
    timestamptz updated_at
    uuid updated_by FK
  }
  PLATFORM_SESSION {
    uuid id PK
    uuid platform_admin_id FK
    text refresh_token_hash
    timestamptz expires_at
    timestamptz revoked_at
    bigint version
    timestamptz created_at
    uuid created_by FK
    timestamptz updated_at
    uuid updated_by FK
  }
  SUPPORT_SESSION {
    uuid id PK
    uuid tenant_id FK
    uuid platform_admin_id FK
    text reason
    timestamptz expires_at
    timestamptz ended_at
    bigint version
    timestamptz created_at
    uuid created_by FK
    timestamptz updated_at
    uuid updated_by FK
  }
```

The fixed V1 permission catalog is:

| Group | Permission keys |
| --- | --- |
| Appointment | `appointment.read`, `appointment.create`, `appointment.update`, `appointment.cancel`, `appointment.delete` |
| Customer | `customer.read`, `customer.create`, `customer.update`, `customer.delete` |
| Vehicle | `vehicle.read`, `vehicle.create`, `vehicle.update_open`, `vehicle.amend_delivered`, `vehicle.delete` |
| Visit | `visit.read`, `visit.create`, `visit.update_open`, `visit.close`, `visit.cancel`, `visit.amend_closed` |
| Work | `checklist.apply`, `checklist.update`, `operation.create`, `operation.update_open`, `operation.void_open`, `media.add`, `media.void_open`, `history.read` |
| Tenant administration | `template.manage`, `user.manage`, `role.manage`, `location.manage`, `tenant.settings`, `audit.read` |
| Trash | `trash.read`, `trash.restore` |

Reception and Technician initially receive the same operational keys: appointment, customer, pre-delivery vehicle, open visit, checklist, operation, media, and history. Their existing `operation.void_open` and `media.void_open` permissions perform soft deletion on eligible open-visit rows. Chief adds visit close/cancel. Customer/vehicle/appointment deletion and trash read/restore default to the protected Tenant Admin, which gets every tenant key. Tenant Admin may edit other roles; authorization uses permission keys and object/location policies, never a role name. Platform rights are not grantable through `ROLE_PERMISSION`.

Constraints: unique `APP_USER.login_name` and `PLATFORM_ADMIN.login_name`; unique `(tenant_id, user_id)` membership; active role/location membership pairs; active `(tenant_id, role_id, permission_key)`; only one protected Admin role per tenant. Deactivating the last active membership with the protected Admin role, soft-deleting that role, or removing its required permissions is rejected within a locked transaction. Temporary passwords expire and force a password change; refresh tokens are stored as hashes and can be revoked. `APP_USER.temp_password_expires_at` remains explicit because a generic `expires_at` on a user would imply that the whole account expires; `AUTH_SESSION.expires_at`, `PLATFORM_SESSION.expires_at`, and `SUPPORT_SESSION.expires_at` are the actual session deadlines.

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
    text national_id
    text tax_id
    text status
    bigint version
    timestamptz created_at
    uuid created_by FK
    timestamptz updated_at
    uuid updated_by FK
    timestamptz deleted_at
    uuid deleted_by FK
  }
  CUSTOMER_CONTACT {
    uuid id PK
    uuid tenant_id FK
    uuid customer_id FK
    text full_name
    text phone
    text email
    boolean is_primary
    bigint version
    timestamptz created_at
    uuid created_by FK
    timestamptz updated_at
    uuid updated_by FK
    timestamptz deleted_at
    uuid deleted_by FK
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
    bigint version
    timestamptz created_at
    uuid created_by FK
    timestamptz updated_at
    uuid updated_by FK
    timestamptz deleted_at
    uuid deleted_by FK
  }
  VEHICLE_CUSTOMER {
    uuid id PK
    uuid tenant_id FK
    uuid vehicle_id FK
    uuid customer_id FK
    timestamptz valid_from
    timestamptz valid_to
    bigint version
    timestamptz created_at
    uuid created_by FK
    timestamptz updated_at
    uuid updated_by FK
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
    bigint version
    timestamptz created_at
    uuid created_by FK
    timestamptz updated_at
    uuid updated_by FK
    timestamptz deleted_at
    uuid deleted_by FK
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
    timestamptz closed_at
    bigint version
    timestamptz created_at
    uuid created_by FK
    timestamptz updated_at
    uuid updated_by FK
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
    timestamptz created_at
    uuid created_by FK
  }
```

`CUSTOMER.kind` is `person` or `organization`. Person name/phone are required for a person. Organization name and exactly one active primary `CUSTOMER_CONTACT` with name/phone are required for an organization. Tax number and email are optional. A customer is a service account, not necessarily the individual who hands over the vehicle.

`VEHICLE_CUSTOMER` is effective-dated. Its creator establishes the link; the actor who ends it is the last updater. A partial unique index permits only one row with `valid_to IS NULL` per `(tenant_id, vehicle_id)`. Historical relationships remain. Plate is required, indexed but not unique, and can represent foreign registrations. VIN, when present, is unique per tenant among active rows after normalization; an absent VIN produces a UI warning. Vehicle master changes after the first delivered visit require a reasoned audit event.

`APPOINTMENT.customer_id` and `vehicle_id` are nullable until intake. Its status is `scheduled`, `canceled`, or `converted`; a canceled appointment remains a business record, whereas only an unconverted erroneous one may enter the trash. `scheduled_at` is the selected appointment instant converted to UTC by server code from the offset-bearing request timestamp. The API returns only the UTC instant, and the app shows it in the device's local time. A unique non-null `SERVICE_VISIT.appointment_id` prevents opening two visits from one appointment. Visit status is `open`, `closed`, or `canceled`. Its tenant, location, customer, and vehicle are required; the customer must be the vehicle's current primary customer when the visit opens. A visit opens when its row is created, so `created_at` is the opening time; `closed_at` is set only on completion, remains immutable, and may differ from a later `updated_at`. Cancellation leaves `closed_at` null. Location is immutable. `previous_visit_id` and `transfer_reason` link a new visit after a documented closure at another location. `pending_items_reason` is required when closing with pending checklist items; `cancellation_reason` is required when canceling. `VISIT_HANDOVER.kind` is `dropoff` or `pickup`, unique per visit/kind. Drop-off name/phone and pickup name are required; staff and `created_at` are server-derived, so no duplicate `occurred_at` is stored. National ID is optional and protected as sensitive data. Odometer is nonnegative or has an unavailable reason.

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
    text status
    bigint version
    timestamptz created_at
    uuid created_by FK
    timestamptz updated_at
    uuid updated_by FK
    timestamptz deleted_at
    uuid deleted_by FK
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
    text status
    bigint version
    timestamptz created_at
    uuid created_by FK
    timestamptz updated_at
    uuid updated_by FK
    timestamptz deleted_at
    uuid deleted_by FK
  }
  TEMPLATE_ITEM {
    uuid id PK
    uuid tenant_id FK
    uuid revision_id FK
    int sort_order
    text label_tr
    text label_en
    text label_es
    bigint version
    timestamptz created_at
    uuid created_by FK
    timestamptz updated_at
    uuid updated_by FK
    timestamptz deleted_at
    uuid deleted_by FK
  }
  SERVICE_OPERATION {
    uuid id PK
    uuid tenant_id FK
    uuid visit_id FK
    uuid template_revision_id FK
    text kind
    text title
    text note
    bigint version
    timestamptz created_at
    uuid created_by FK
    timestamptz updated_at
    uuid updated_by FK
    timestamptz deleted_at
    uuid deleted_by FK
  }
  OPERATION_CHECKLIST_ITEM {
    uuid id PK
    uuid tenant_id FK
    uuid operation_id FK
    uuid template_item_id FK
    int sort_order
    text label_tr_snapshot
    text label_en_snapshot
    text label_es_snapshot
    text status
    text not_applicable_reason
    bigint version
    timestamptz created_at
    uuid created_by FK
    timestamptz updated_at
    uuid updated_by FK
  }
  OPERATION_PART {
    uuid id PK
    uuid tenant_id FK
    uuid operation_id FK
    text part_name
    text part_code
    numeric quantity
    bigint version
    timestamptz created_at
    uuid created_by FK
    timestamptz updated_at
    uuid updated_by FK
    timestamptz deleted_at
    uuid deleted_by FK
  }
  MEDIA_ASSET {
    uuid id PK
    uuid tenant_id FK
    text storage_key
    text mime_type
    bigint size_bytes
    text sha256
    text status
    bigint version
    timestamptz created_at
    uuid created_by FK
    timestamptz updated_at
    uuid updated_by FK
  }
  VISIT_MEDIA {
    uuid id PK
    uuid tenant_id FK
    uuid visit_id FK
    uuid operation_id FK
    uuid asset_id FK
    text purpose
    bigint version
    timestamptz created_at
    uuid created_by FK
    timestamptz updated_at
    uuid updated_by FK
    timestamptz deleted_at
    uuid deleted_by FK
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
    timestamptz created_at
    uuid created_by FK
  }
```

`TEMPLATE_REVISION.status` is `draft` or `published`. Publishing changes that status, writes an audit event, and freezes the revision and its items; the event time replaces `published_at`. `SERVICE_OPERATION.kind` is `maintenance` or `free`. Maintenance requires a published revision; free work requires a title and at least one note or image. Applying a revision copies its item labels into `OPERATION_CHECKLIST_ITEM`; later template edits cannot change a historical visit. Checklist states are `pending`, `done`, `not_applicable`; the last state requires a reason. Every item mutation updates its last actor/time and creates an audit event from which the timeline is rendered. Parts belong to operations, not individual checklist items. `OPERATION_PART.quantity > 0`; no stock or pricing relationships exist. On an open visit, operation, part, and media-link removal uses `deleted_at`/`deleted_by` rather than a separate `voided_at`.

`MEDIA_ASSET` contains only metadata and a private storage key, never a public path. `VISIT_MEDIA` links it to intake or an operation; an operation link must point to the same visit. Uploaded files are validated, stored under opaque keys, and reconciled against DB metadata so failed writes do not leave permanent orphan files. `INTAKE_CAPTURE` is created only after manual entry or OCR confirmation/correction; its `created_at`/`created_by` are the confirmation time/actor, replacing duplicate `confirmed_at`/`confirmed_by` fields. `ocr_candidate` and `asset_id` may be null for manual entry. The confirmed value is what updates the actual vehicle/visit field.

## D. Canonical audit events and derived timeline

```mermaid
erDiagram
  TENANT o|--o{ AUDIT_EVENT : scopes
  ACTOR ||--o{ AUDIT_EVENT : causes
  SERVICE_VISIT o|--o{ AUDIT_EVENT : groups
  SUPPORT_SESSION o|--o{ AUDIT_EVENT : produces

  AUDIT_EVENT {
    uuid id PK
    uuid tenant_id FK
    uuid location_id FK
    uuid visit_id FK
    uuid support_session_id FK
    text action
    text subject_type
    uuid subject_id
    jsonb before_data
    jsonb after_data
    text reason
    text actor_name_snapshot
    uuid request_id
    timestamptz created_at
    uuid created_by FK
  }
```

`AUDIT_EVENT` is the only persistent event history. `created_at` is the server UTC event time and `created_by` references the stable `ACTOR`; the actor name snapshot survives renaming or deactivation. `subject_type`/`subject_id` identify the affected row, and `visit_id` groups related operation, part, media, handover, and checklist changes into a visit timeline; each applicable trigger derives the visit ID from the affected row's parent relationship. One request may produce several row events; the timeline groups them by `request_id`, maps `action` to localized TR/EN/ES text, and exposes only fields allowed to the viewer. There is no `RECORD_HISTORY` or `RECORD_AMENDMENT` table. A reasoned amendment is a guarded update with mandatory reason and preserved before/after values in audit.

Database audit triggers capture INSERT, UPDATE, and DELETE on auditable tenant and global tables, including permission changes, publication, soft deletion, and restoration; they exclude `AUDIT_EVENT` itself to avoid recursion. The application sets transaction-local tenant, actor, request ID, action, and reason; missing context rejects a write. A row mutation and its audit event commit or roll back together. Authentication events and platform support reads have no corresponding row write and are recorded by centralized application workflows; a support read is not returned if its audit insert fails. No mutation writes a second, manual copy of the same row event. The app role cannot UPDATE, DELETE, or soft-delete audit rows. Password hashes, tokens, and secrets never enter audit JSON; sensitive personal values are restricted in audit access and redacted in ordinary timelines. Tenant events require `tenant_id`; platform login/security and tenant-provisioning events may have none and use a separate authorized read path.

Soft deletion is an UPDATE setting `deleted_at`/`deleted_by` and updating `updated_at`/`updated_by`; it is audited as a delete action. Restoration clears the deletion pair, sets the update pair, and is audited as a restore action. The previous deletion actor/time remain in immutable audit even after the row is restored. The trash query is tenant-scoped and permission-protected. Restoring a row must recheck active-row uniqueness, references, last-admin protection, visit state, and location access; a conflict leaves it in trash. No hard-delete cascade may erase business or audit history.

## Indexes, migration order, and verification

- Unique: global login names for each identity type; active tenant/user membership; active tenant role name; active membership-role and membership-location pairs; active role-permission pair; template code and revision number; non-null appointment-to-visit link; visit/handover kind; current vehicle-customer association; non-null normalized VIN among active vehicles within a tenant. Use partial unique indexes with `deleted_at IS NULL` where trash is supported; a conflicting restore fails without changing the deleted row.
- Search: `(tenant_id, normalized_plate)`, active customer name/phone within tenant, `(tenant_id, location_id, scheduled_at)` for appointments, `(tenant_id, location_id, status, created_at)` for visits, `(tenant_id, visit_id, created_at)` and `(tenant_id, subject_type, subject_id, created_at)` for audit-backed history, `(tenant_id, created_at, action)` for audit, and `(tenant_id, deleted_at)` on trash-eligible tables. Add text-search indexes only when pilot queries justify them.
- Migrate in order: tenant/global identity/actor/permission definitions; customer/vehicle; appointment/visit/handover; templates/operations/media; audit; RLS policies, triggers, indexes. Each migration has an upgrade path and a tested rollback or forward-fix procedure.
- Integration tests must use at least two tenants and two locations. Try guessed IDs and direct repository calls across tenant boundaries, wrong-location writes, last-admin removal, concurrent version conflicts, mandatory amendment reasons, and audit rollback when a row write fails. Verify every auditable write yields an immutable event, multi-row timeline grouping/redaction, successful and conflicting trash restores, forbidden deletion of protected/historical records, publication status and frozen revisions, server-clock UTC automatic timestamps despite an incorrect device clock, offset-bearing appointment input converted to UTC, UTC API output, and device-local display when devices use different time zones. Restore a database and its media from backup before a production release.

PostgreSQL `timestamptz` represents an instant and does not retain the request's input offset; the product stores the UTC appointment instant only. See the [PostgreSQL date/time documentation](https://www.postgresql.org/docs/current/datatype-datetime.html).

## E. Complete database schema (single diagram)

This single diagram repeats every table and column from sections A-D and shows every declared foreign key, including tenant scope and lifecycle actor references. For tenant-owned children, the `tenant_id` and parent-ID columns form the composite foreign key described above. An optional parent end denotes a nullable foreign key; the one-to-one edges denote unique nullable references. `AUDIT_EVENT.subject_type`/`subject_id` are a polymorphic subject pointer, not a database foreign key. The seeded system `ACTOR` is the creation-metadata bootstrap exception.

```mermaid
erDiagram
  APP_USER o|--o| ACTOR : app_user_id
  PLATFORM_ADMIN o|--o| ACTOR : platform_admin_id
  ACTOR ||--o{ TENANT : created_by
  ACTOR o|--o{ TENANT : updated_by
  TENANT ||--o{ LOCATION : tenant_id
  ACTOR ||--o{ LOCATION : created_by
  ACTOR o|--o{ LOCATION : updated_by
  ACTOR ||--o{ APP_USER : created_by
  ACTOR o|--o{ APP_USER : updated_by
  APP_USER ||--o{ AUTH_SESSION : user_id
  ACTOR ||--o{ AUTH_SESSION : created_by
  ACTOR o|--o{ AUTH_SESSION : updated_by
  TENANT ||--o{ TENANT_MEMBERSHIP : tenant_id
  APP_USER ||--o{ TENANT_MEMBERSHIP : user_id
  ACTOR ||--o{ TENANT_MEMBERSHIP : created_by
  ACTOR o|--o{ TENANT_MEMBERSHIP : updated_by
  TENANT ||--o{ MEMBERSHIP_LOCATION : tenant_id
  TENANT_MEMBERSHIP ||--o{ MEMBERSHIP_LOCATION : membership_id
  LOCATION ||--o{ MEMBERSHIP_LOCATION : location_id
  ACTOR ||--o{ MEMBERSHIP_LOCATION : created_by
  ACTOR o|--o{ MEMBERSHIP_LOCATION : updated_by
  ACTOR o|--o{ MEMBERSHIP_LOCATION : deleted_by
  TENANT ||--o{ TENANT_ROLE : tenant_id
  ACTOR ||--o{ TENANT_ROLE : created_by
  ACTOR o|--o{ TENANT_ROLE : updated_by
  ACTOR o|--o{ TENANT_ROLE : deleted_by
  TENANT ||--o{ MEMBERSHIP_ROLE : tenant_id
  TENANT_MEMBERSHIP ||--o{ MEMBERSHIP_ROLE : membership_id
  TENANT_ROLE ||--o{ MEMBERSHIP_ROLE : role_id
  ACTOR ||--o{ MEMBERSHIP_ROLE : created_by
  ACTOR o|--o{ MEMBERSHIP_ROLE : updated_by
  ACTOR o|--o{ MEMBERSHIP_ROLE : deleted_by
  ACTOR ||--o{ PERMISSION_DEFINITION : created_by
  TENANT ||--o{ ROLE_PERMISSION : tenant_id
  TENANT_ROLE ||--o{ ROLE_PERMISSION : role_id
  PERMISSION_DEFINITION ||--o{ ROLE_PERMISSION : permission_key
  ACTOR ||--o{ ROLE_PERMISSION : created_by
  ACTOR o|--o{ ROLE_PERMISSION : updated_by
  ACTOR o|--o{ ROLE_PERMISSION : deleted_by
  ACTOR ||--o{ PLATFORM_ADMIN : created_by
  ACTOR o|--o{ PLATFORM_ADMIN : updated_by
  PLATFORM_ADMIN ||--o{ PLATFORM_SESSION : platform_admin_id
  ACTOR ||--o{ PLATFORM_SESSION : created_by
  ACTOR o|--o{ PLATFORM_SESSION : updated_by
  TENANT ||--o{ SUPPORT_SESSION : tenant_id
  PLATFORM_ADMIN ||--o{ SUPPORT_SESSION : platform_admin_id
  ACTOR ||--o{ SUPPORT_SESSION : created_by
  ACTOR o|--o{ SUPPORT_SESSION : updated_by
  TENANT ||--o{ CUSTOMER : tenant_id
  ACTOR ||--o{ CUSTOMER : created_by
  ACTOR o|--o{ CUSTOMER : updated_by
  ACTOR o|--o{ CUSTOMER : deleted_by
  TENANT ||--o{ CUSTOMER_CONTACT : tenant_id
  CUSTOMER ||--o{ CUSTOMER_CONTACT : customer_id
  ACTOR ||--o{ CUSTOMER_CONTACT : created_by
  ACTOR o|--o{ CUSTOMER_CONTACT : updated_by
  ACTOR o|--o{ CUSTOMER_CONTACT : deleted_by
  TENANT ||--o{ VEHICLE : tenant_id
  ACTOR ||--o{ VEHICLE : created_by
  ACTOR o|--o{ VEHICLE : updated_by
  ACTOR o|--o{ VEHICLE : deleted_by
  TENANT ||--o{ VEHICLE_CUSTOMER : tenant_id
  VEHICLE ||--o{ VEHICLE_CUSTOMER : vehicle_id
  CUSTOMER ||--o{ VEHICLE_CUSTOMER : customer_id
  ACTOR ||--o{ VEHICLE_CUSTOMER : created_by
  ACTOR o|--o{ VEHICLE_CUSTOMER : updated_by
  TENANT ||--o{ APPOINTMENT : tenant_id
  LOCATION ||--o{ APPOINTMENT : location_id
  CUSTOMER o|--o{ APPOINTMENT : customer_id
  VEHICLE o|--o{ APPOINTMENT : vehicle_id
  ACTOR ||--o{ APPOINTMENT : created_by
  ACTOR o|--o{ APPOINTMENT : updated_by
  ACTOR o|--o{ APPOINTMENT : deleted_by
  TENANT ||--o{ SERVICE_VISIT : tenant_id
  LOCATION ||--o{ SERVICE_VISIT : location_id
  CUSTOMER ||--o{ SERVICE_VISIT : customer_id
  VEHICLE ||--o{ SERVICE_VISIT : vehicle_id
  APPOINTMENT o|--o| SERVICE_VISIT : appointment_id
  SERVICE_VISIT o|--o{ SERVICE_VISIT : previous_visit_id
  ACTOR ||--o{ SERVICE_VISIT : created_by
  ACTOR o|--o{ SERVICE_VISIT : updated_by
  TENANT ||--o{ VISIT_HANDOVER : tenant_id
  SERVICE_VISIT ||--o{ VISIT_HANDOVER : visit_id
  APP_USER ||--o{ VISIT_HANDOVER : staff_user_id
  ACTOR ||--o{ VISIT_HANDOVER : created_by
  TENANT ||--o{ CHECKLIST_TEMPLATE : tenant_id
  ACTOR ||--o{ CHECKLIST_TEMPLATE : created_by
  ACTOR o|--o{ CHECKLIST_TEMPLATE : updated_by
  ACTOR o|--o{ CHECKLIST_TEMPLATE : deleted_by
  TENANT ||--o{ TEMPLATE_REVISION : tenant_id
  CHECKLIST_TEMPLATE ||--o{ TEMPLATE_REVISION : template_id
  ACTOR ||--o{ TEMPLATE_REVISION : created_by
  ACTOR o|--o{ TEMPLATE_REVISION : updated_by
  ACTOR o|--o{ TEMPLATE_REVISION : deleted_by
  TENANT ||--o{ TEMPLATE_ITEM : tenant_id
  TEMPLATE_REVISION ||--o{ TEMPLATE_ITEM : revision_id
  ACTOR ||--o{ TEMPLATE_ITEM : created_by
  ACTOR o|--o{ TEMPLATE_ITEM : updated_by
  ACTOR o|--o{ TEMPLATE_ITEM : deleted_by
  TENANT ||--o{ SERVICE_OPERATION : tenant_id
  SERVICE_VISIT ||--o{ SERVICE_OPERATION : visit_id
  TEMPLATE_REVISION o|--o{ SERVICE_OPERATION : template_revision_id
  ACTOR ||--o{ SERVICE_OPERATION : created_by
  ACTOR o|--o{ SERVICE_OPERATION : updated_by
  ACTOR o|--o{ SERVICE_OPERATION : deleted_by
  TENANT ||--o{ OPERATION_CHECKLIST_ITEM : tenant_id
  SERVICE_OPERATION ||--o{ OPERATION_CHECKLIST_ITEM : operation_id
  TEMPLATE_ITEM o|--o{ OPERATION_CHECKLIST_ITEM : template_item_id
  ACTOR ||--o{ OPERATION_CHECKLIST_ITEM : created_by
  ACTOR o|--o{ OPERATION_CHECKLIST_ITEM : updated_by
  TENANT ||--o{ OPERATION_PART : tenant_id
  SERVICE_OPERATION ||--o{ OPERATION_PART : operation_id
  ACTOR ||--o{ OPERATION_PART : created_by
  ACTOR o|--o{ OPERATION_PART : updated_by
  ACTOR o|--o{ OPERATION_PART : deleted_by
  TENANT ||--o{ MEDIA_ASSET : tenant_id
  ACTOR ||--o{ MEDIA_ASSET : created_by
  ACTOR o|--o{ MEDIA_ASSET : updated_by
  TENANT ||--o{ VISIT_MEDIA : tenant_id
  SERVICE_VISIT ||--o{ VISIT_MEDIA : visit_id
  SERVICE_OPERATION o|--o{ VISIT_MEDIA : operation_id
  MEDIA_ASSET ||--o{ VISIT_MEDIA : asset_id
  ACTOR ||--o{ VISIT_MEDIA : created_by
  ACTOR o|--o{ VISIT_MEDIA : updated_by
  ACTOR o|--o{ VISIT_MEDIA : deleted_by
  TENANT ||--o{ INTAKE_CAPTURE : tenant_id
  SERVICE_VISIT ||--o{ INTAKE_CAPTURE : visit_id
  MEDIA_ASSET o|--o{ INTAKE_CAPTURE : asset_id
  ACTOR ||--o{ INTAKE_CAPTURE : created_by
  TENANT o|--o{ AUDIT_EVENT : tenant_id
  LOCATION o|--o{ AUDIT_EVENT : location_id
  SERVICE_VISIT o|--o{ AUDIT_EVENT : visit_id
  SUPPORT_SESSION o|--o{ AUDIT_EVENT : support_session_id
  ACTOR ||--o{ AUDIT_EVENT : created_by

  ACTOR {
    uuid id PK
    text kind
    uuid app_user_id FK
    uuid platform_admin_id FK
    text system_key
    timestamptz created_at
  }
  TENANT {
    uuid id PK
    text name
    text status
    text default_locale
    bigint version
    timestamptz created_at
    uuid created_by FK
    timestamptz updated_at
    uuid updated_by FK
  }
  LOCATION {
    uuid id PK
    uuid tenant_id FK
    text name
    text status
    bigint version
    timestamptz created_at
    uuid created_by FK
    timestamptz updated_at
    uuid updated_by FK
  }
  APP_USER {
    uuid id PK
    text login_name UK
    text password_hash
    boolean must_change_password
    timestamptz temp_password_expires_at
    text status
    bigint version
    timestamptz created_at
    uuid created_by FK
    timestamptz updated_at
    uuid updated_by FK
  }
  AUTH_SESSION {
    uuid id PK
    uuid user_id FK
    text refresh_token_hash
    timestamptz expires_at
    timestamptz revoked_at
    bigint version
    timestamptz created_at
    uuid created_by FK
    timestamptz updated_at
    uuid updated_by FK
  }
  TENANT_MEMBERSHIP {
    uuid id PK
    uuid tenant_id FK
    uuid user_id FK
    text display_name
    text status
    bigint version
    timestamptz created_at
    uuid created_by FK
    timestamptz updated_at
    uuid updated_by FK
  }
  MEMBERSHIP_LOCATION {
    uuid tenant_id FK
    uuid membership_id FK
    uuid location_id FK
    bigint version
    timestamptz created_at
    uuid created_by FK
    timestamptz updated_at
    uuid updated_by FK
    timestamptz deleted_at
    uuid deleted_by FK
  }
  TENANT_ROLE {
    uuid id PK
    uuid tenant_id FK
    text name
    boolean protected_admin
    text status
    bigint version
    timestamptz created_at
    uuid created_by FK
    timestamptz updated_at
    uuid updated_by FK
    timestamptz deleted_at
    uuid deleted_by FK
  }
  MEMBERSHIP_ROLE {
    uuid tenant_id FK
    uuid membership_id FK
    uuid role_id FK
    bigint version
    timestamptz created_at
    uuid created_by FK
    timestamptz updated_at
    uuid updated_by FK
    timestamptz deleted_at
    uuid deleted_by FK
  }
  PERMISSION_DEFINITION {
    text permission_key PK
    text description
    timestamptz created_at
    uuid created_by FK
  }
  ROLE_PERMISSION {
    uuid tenant_id FK
    uuid role_id FK
    text permission_key FK
    bigint version
    timestamptz created_at
    uuid created_by FK
    timestamptz updated_at
    uuid updated_by FK
    timestamptz deleted_at
    uuid deleted_by FK
  }
  PLATFORM_ADMIN {
    uuid id PK
    text login_name UK
    text password_hash
    text status
    bigint version
    timestamptz created_at
    uuid created_by FK
    timestamptz updated_at
    uuid updated_by FK
  }
  PLATFORM_SESSION {
    uuid id PK
    uuid platform_admin_id FK
    text refresh_token_hash
    timestamptz expires_at
    timestamptz revoked_at
    bigint version
    timestamptz created_at
    uuid created_by FK
    timestamptz updated_at
    uuid updated_by FK
  }
  SUPPORT_SESSION {
    uuid id PK
    uuid tenant_id FK
    uuid platform_admin_id FK
    text reason
    timestamptz expires_at
    timestamptz ended_at
    bigint version
    timestamptz created_at
    uuid created_by FK
    timestamptz updated_at
    uuid updated_by FK
  }
  CUSTOMER {
    uuid id PK
    uuid tenant_id FK
    text kind
    text first_name
    text last_name
    text organization_name
    text phone
    text email
    text national_id
    text tax_id
    text status
    bigint version
    timestamptz created_at
    uuid created_by FK
    timestamptz updated_at
    uuid updated_by FK
    timestamptz deleted_at
    uuid deleted_by FK
  }
  CUSTOMER_CONTACT {
    uuid id PK
    uuid tenant_id FK
    uuid customer_id FK
    text full_name
    text phone
    text email
    boolean is_primary
    bigint version
    timestamptz created_at
    uuid created_by FK
    timestamptz updated_at
    uuid updated_by FK
    timestamptz deleted_at
    uuid deleted_by FK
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
    bigint version
    timestamptz created_at
    uuid created_by FK
    timestamptz updated_at
    uuid updated_by FK
    timestamptz deleted_at
    uuid deleted_by FK
  }
  VEHICLE_CUSTOMER {
    uuid id PK
    uuid tenant_id FK
    uuid vehicle_id FK
    uuid customer_id FK
    timestamptz valid_from
    timestamptz valid_to
    bigint version
    timestamptz created_at
    uuid created_by FK
    timestamptz updated_at
    uuid updated_by FK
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
    bigint version
    timestamptz created_at
    uuid created_by FK
    timestamptz updated_at
    uuid updated_by FK
    timestamptz deleted_at
    uuid deleted_by FK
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
    timestamptz closed_at
    bigint version
    timestamptz created_at
    uuid created_by FK
    timestamptz updated_at
    uuid updated_by FK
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
    timestamptz created_at
    uuid created_by FK
  }
  CHECKLIST_TEMPLATE {
    uuid id PK
    uuid tenant_id FK
    text code
    text status
    bigint version
    timestamptz created_at
    uuid created_by FK
    timestamptz updated_at
    uuid updated_by FK
    timestamptz deleted_at
    uuid deleted_by FK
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
    text status
    bigint version
    timestamptz created_at
    uuid created_by FK
    timestamptz updated_at
    uuid updated_by FK
    timestamptz deleted_at
    uuid deleted_by FK
  }
  TEMPLATE_ITEM {
    uuid id PK
    uuid tenant_id FK
    uuid revision_id FK
    int sort_order
    text label_tr
    text label_en
    text label_es
    bigint version
    timestamptz created_at
    uuid created_by FK
    timestamptz updated_at
    uuid updated_by FK
    timestamptz deleted_at
    uuid deleted_by FK
  }
  SERVICE_OPERATION {
    uuid id PK
    uuid tenant_id FK
    uuid visit_id FK
    uuid template_revision_id FK
    text kind
    text title
    text note
    bigint version
    timestamptz created_at
    uuid created_by FK
    timestamptz updated_at
    uuid updated_by FK
    timestamptz deleted_at
    uuid deleted_by FK
  }
  OPERATION_CHECKLIST_ITEM {
    uuid id PK
    uuid tenant_id FK
    uuid operation_id FK
    uuid template_item_id FK
    int sort_order
    text label_tr_snapshot
    text label_en_snapshot
    text label_es_snapshot
    text status
    text not_applicable_reason
    bigint version
    timestamptz created_at
    uuid created_by FK
    timestamptz updated_at
    uuid updated_by FK
  }
  OPERATION_PART {
    uuid id PK
    uuid tenant_id FK
    uuid operation_id FK
    text part_name
    text part_code
    numeric quantity
    bigint version
    timestamptz created_at
    uuid created_by FK
    timestamptz updated_at
    uuid updated_by FK
    timestamptz deleted_at
    uuid deleted_by FK
  }
  MEDIA_ASSET {
    uuid id PK
    uuid tenant_id FK
    text storage_key
    text mime_type
    bigint size_bytes
    text sha256
    text status
    bigint version
    timestamptz created_at
    uuid created_by FK
    timestamptz updated_at
    uuid updated_by FK
  }
  VISIT_MEDIA {
    uuid id PK
    uuid tenant_id FK
    uuid visit_id FK
    uuid operation_id FK
    uuid asset_id FK
    text purpose
    bigint version
    timestamptz created_at
    uuid created_by FK
    timestamptz updated_at
    uuid updated_by FK
    timestamptz deleted_at
    uuid deleted_by FK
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
    timestamptz created_at
    uuid created_by FK
  }
  AUDIT_EVENT {
    uuid id PK
    uuid tenant_id FK
    uuid location_id FK
    uuid visit_id FK
    uuid support_session_id FK
    text action
    text subject_type
    uuid subject_id
    jsonb before_data
    jsonb after_data
    text reason
    text actor_name_snapshot
    uuid request_id
    timestamptz created_at
    uuid created_by FK
  }
```

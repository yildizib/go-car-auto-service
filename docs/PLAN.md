# Go Electric V1 plan

Status: agreed planning baseline. No application behavior is implemented yet.

This is the entry point for the product plan. The [screen flows](FLOWS.md), [database design](ERD.md), and [development and release workflow](WORKFLOW.md) are normative parts of this plan. A change to one of these decisions must update all affected documents in the same review.

The [V1 delivery tasks and progress ledger](TASKS.md) break this plan into issue-sized work; their checkboxes do not imply that application behavior is already implemented.

## Product and delivery

- Build an online-only, multi-tenant SaaS for electric car and van service businesses. Pilot with one tenant and one location without hard-coding either limit.
- Use one Flutter client codebase for Android, iOS, macOS, Windows, and Linux. Prioritize Android and the three desktop platforms, then iOS. There is no browser client in V1. Structure the client from inner to outer as core, facade, service, UI service, and UI. UI widgets may call UI services only; they never access a service or facade directly. Keep domain rules in core and platform/network/persistence details behind the appropriate boundaries.
- Ship the platform administrator interface as a separate desktop package from the same Flutter source tree. It uses a separate platform identity and server authorization path.
- Provide Turkish, English, and Spanish UI and checklist template text. Staff-entered free text remains in its original language.
- The server application clock creates automatic `created_at`, `updated_at`, `deleted_at`, and audit event times in UTC. Every mutable record has immutable, non-null `created_at`/`created_by`; `updated_at`/`updated_by` start null and identify the latest change. Soft-deletable records also have nullable `deleted_at`/`deleted_by`. Each paired time/actor is written together in the business transaction. Ordinary mutations send no client event time. APIs return UTC ISO 8601 timestamps with `Z`; apps display them in the device's local time. For an appointment, the client sends the selected date/time as an ISO 8601 value with an explicit UTC offset (for example, `2026-11-26T11:30:00+03:00`). Server code parses it and stores only the resulting UTC instant in `scheduled_at`. `scheduled_at` is distinct from the server-generated record timestamps.
- Use a TypeScript/NestJS/TypeORM/PostgreSQL modular monolith with clean architecture boundaries: domain and use cases depend on ports, while HTTP and TypeORM adapters implement the edges. Use migrations and transactions. API instances are stateless and may run concurrently. Put local Docker Compose and VPS deployment configuration in `infra/`: reproducible API/PostgreSQL startup, versioned API image, health checks, migration setup, and example configuration without secrets. Production configuration uses the private shared external media mount and supports database/media backup and restore.
- Use PostgreSQL-generated `bigint` primary keys for every table and matching `bigint` foreign keys. Keep permission keys and tenant-scoped grant tuples unique as business keys. Return IDs as decimal strings in APIs so TypeScript/JSON do not lose 64-bit precision; numeric IDs grant no access by themselves. Keep a UUID only for request correlation in audit events.
- Use a shared PostgreSQL database with tenant-scoped rows, composite tenant foreign keys, and PostgreSQL row-level security. A tenant can have many service locations. Customers and vehicles are shared among locations of the same tenant and are never shared across independent tenants.
- Store media behind a storage port. The first VPS deployment uses private files on a shared externally mounted HDD; an S3-compatible adapter is the later multi-host path. Back up the database and media off-site with encryption and test restores.
- Pilot through a private Android APK and desktop packages. Use registered-device iOS distribution for its later pilot; choose broader private distribution only when needed.

## People, vehicles, and locations

- A customer is a person or an organization. A person needs name and phone. An organization needs a company name and a primary contact's name and phone. Email, national ID, and tax registration number are optional.
- A vehicle has one current primary customer; customer association changes remain historical. A plate is required but is free text, including foreign plates. VIN is optional, with a warning when absent. Potential duplicate matches are shown but never merged automatically.
- An appointment may start with contact name, phone, a selected date/time with an explicit UTC offset, reason, and optional plate. It does not require a full customer or vehicle record. Server code validates the offset-bearing timestamp and converts it to UTC; the appointment stores only `scheduled_at` as an instant, without a separate local time or zone field. On arrival, staff match or create customer/vehicle records and open exactly one linked visit without re-entering appointment details.
- A visit belongs to exactly one vehicle, customer, tenant, and immutable service location. Staff may read visits across their tenant; ordinary writes require assignment to that location. A user assigned to multiple locations selects an active location, visible throughout the UI.
- The vehicle drop-off person's name and phone are required for every intake. National ID and email are optional. The receiving staff member and timestamp come from the authenticated request and server clock. At closure, record the pickup person's name, delivering staff member, and server timestamp.
- After the first delivered visit, vehicle master data changes require a reasoned Tenant Admin amendment. Closed visits are read-only except for such amendments. Customer and vehicle history always shows the visit's actual service location.
- A move between locations is represented by closing the visit at location A with a reason and opening a linked visit at location B. `closed_at` records the actual completion time and does not change after a later amendment. Locations are deactivated, not put in the trash.

## Service work

- A visit can contain multiple operations. There is no visit owner, staff assignment, workstation management, or separate work board in V1. A filtered visit list shows open and historical work. Each operation, checklist change, media link, part entry, and correction records its actual actor and time.
- Maintenance operations use an administrator-published checklist revision. Mileage may suggest a template; a worker confirms the choice. Checklist items have `pending`, `done`, and `not_applicable` states. `not_applicable` needs an item reason. Notes, photos, and replaced parts belong to the overall maintenance operation, not individual checklist items.
- An untemplated operation needs a short title plus a note or photo. Replaced parts are optional in both operation types; V1 stores part name, quantity, and optional code without inventory, pricing, or invoicing.
- A Chief or a role granted `visit.close`/`visit.cancel` can close or cancel a visit. Closure needs a result summary, the pickup person's name, and an explanation for pending checklist items. Cancellation needs a reason. Closed records are locked.
- `AUDIT_EVENT` is the single append-only event history. Automatic database audit triggers capture all successful row writes, including soft deletion and restoration, in the same transaction; centralized application flows log sign-ins and platform support reads. Ordinary business-record reads are not audited. The user-facing timeline is a permission-filtered, localized view of audit events, grouped by request where one action changes several rows. Audit events cannot be edited, deleted, or restored from a trash view. A reasoned closed-visit or delivered-vehicle amendment keeps old/new values and its actor in the same audit trail; it needs no separate history or amendment table.
- Eligible customer, vehicle, appointment, nonprotected role, draft template, operation, part, and media-link records use soft deletion and a tenant-scoped trash view. Permission and membership assignment rows use the same deletion metadata for revocation but are regranted only through permission-checked administration, outside the general trash view. Deletion preserves references and creates an audit event; restoration clears the deletion fields, updates the last-modified fields, checks active-record uniqueness and business constraints, and creates another audit event. Cancellation, deactivation, session revocation, and published-revision immutability remain distinct business states. Closed visits, handovers, published revisions, identities, sessions, and audit events are not trash items.
- Android and iOS camera OCR may propose a plate, VIN, or odometer reading. The user confirms or corrects it before save. OCR failure falls back to free text. The source image is attached to intake. Desktop intake uses manual entry and optional image attachment. Speech-to-text and other AI features are excluded.

## Roles and administration

- Define a fixed, versioned permission catalog before default roles. Tenant Admins can create and edit their tenant's role-to-permission mappings; application logic never grants rights by role name alone.
- Reception and Technician begin with the same operational rights: appointment, customer, and pre-delivery vehicle management; intake and open visit updates; checklist and operation edits; media changes; and history reading. Chief begins with those rights plus visit close/cancel. The protected Tenant Admin role has every tenant permission, including user, role, location, template, settings, amendment, and audit management.
- Every tenant must retain at least one active Tenant Admin. Its protected role cannot be deleted or stripped of its required rights. Platform Admin is a separate identity, not a tenant role.
- A Tenant Admin creates users with an expiring temporary password and assigns roles and locations. First login requires a password change. A Tenant Admin manages only their own tenant.
- Platform Admin can provision tenants and their first Tenant Admin. Support access is reasoned, time-limited, read-only, and audited for every read. Platform administrators require strong MFA. Client-side navigation is never the authorization boundary.

## Explicit V1 exclusions

No speech-to-text, offline mode, browser client, customer portal, inventory, prices, payment, invoicing, PDF service summary, workstation board, automatic work assignment, or historical paper import. These require separate decisions before implementation.

## Implementation order and acceptance

1. Establish tenant identity, memberships, protected administration, permission checks, RLS, migrations, and automated two-tenant isolation tests.
2. Deliver customer/vehicle search, minimal appointments, intake, handovers, and visit history.
3. Deliver templates, maintenance and free operations, media/parts, closure, the audit-derived timeline, reasoned amendments, and eligible-record trash/restore.
4. Add mobile OCR confirmation, all three locales, desktop packages and platform package; pilot with one tenant/location, then the iOS pilot.

Acceptance must cover two-tenant isolation; assigned-location write denial and cross-location read; last-admin protection; immediate permission revocation; appointment-to-visit uniqueness; concurrent database ID generation and lossless decimal-string ID round trips; server-clock UTC metadata and immutable audit ordering when a device clock is wrong; required creator metadata and nullable paired update/deletion metadata; offset-bearing appointment input converted to UTC, UTC API output, and device-local display on later reads; OCR success, correction, and failure; absent VIN and foreign plate; person/company histories; per-step actors; incomplete-checklist closure reasons; audit-derived timeline and reasoned amendment completeness; eligible-record trash, restore conflicts, and forbidden deletion of protected/historical records; concurrent edits; shared media from two instances; backup restore; and TR/EN/ES UI.

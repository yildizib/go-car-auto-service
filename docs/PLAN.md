# Go Electric V1 plan

Status: agreed planning baseline. No application behavior is implemented yet.

This is the entry point for the product plan. The [screen flows](FLOWS.md), [database design](ERD.md), and [development and release workflow](WORKFLOW.md) are normative parts of this plan. A change to one of these decisions must update all affected documents in the same review.

## Product and delivery

- Build an online-only, multi-tenant SaaS for electric car and van service businesses. Pilot with one tenant and one location without hard-coding either limit.
- Use one Flutter client codebase for Android, iOS, macOS, Windows, and Linux. Prioritize Android and the three desktop platforms, then iOS. There is no browser client in V1.
- Ship the platform administrator interface as a separate desktop package from the same Flutter source tree. It uses a separate platform identity and server authorization path.
- Provide Turkish, English, and Spanish UI and checklist template text. Staff-entered free text remains in its original language.
- Canonical instants are UTC. The server application clock creates `created_at`, `updated_at` (`modified_at`), visit, handover, timeline, and audit instants in UTC; ordinary mutations do not send a client timestamp. APIs return UTC ISO 8601 timestamps with `Z`. Each app displays them in its effective time zone: a setting stored only on that device/app installation, or the device zone when unset. A physical appointment is the exception to server-generated time: the client sends the chosen local date/time, IANA zone, and UTC offset. The form defaults to the effective app zone and permits an override for that appointment. Server code validates the zone/offset and converts the choice to UTC; the database performs no business time-zone conversion. Store the UTC appointment instant and its original selected zone, then return the instant in UTC with zone metadata. Show its service-location time prominently and, when known, the customer/contact-zone equivalent. Appointment day lists and personal history/audit date filters use the effective app zone by default; the appointment list also permits a zone override. Server code converts local date boundaries to half-open UTC ranges. Never infer a zone from language, phone number, or country alone.
- Use a TypeScript/NestJS/TypeORM/PostgreSQL modular monolith. Separate domain rules and use cases from HTTP and persistence adapters. Use migrations and transactions. API instances are stateless and may run concurrently.
- Use a shared PostgreSQL database with tenant-scoped rows, composite tenant foreign keys, and PostgreSQL row-level security. A tenant can have many service locations. Customers and vehicles are shared among locations of the same tenant and are never shared across independent tenants.
- Store media behind a storage port. The first VPS deployment uses private files on a shared externally mounted HDD; an S3-compatible adapter is the later multi-host path. Back up the database and media off-site with encryption and test restores.
- Pilot through a private Android APK and desktop packages. Use registered-device iOS distribution for its later pilot; choose broader private distribution only when needed.

## People, vehicles, and locations

- A customer is a person or an organization. A person needs name and phone. An organization needs a company name and a primary contact's name and phone. Email, national ID, and tax registration number are optional. A customer and organization contact may each have an optional preferred IANA time zone for explaining appointment times across regions; the contact preference takes precedence for that contact.
- A vehicle has one current primary customer; customer association changes remain historical. A plate is required but is free text, including foreign plates. VIN is optional, with a warning when absent. Potential duplicate matches are shown but never merged automatically.
- An appointment may start with contact name, phone, a local date/time in the selected booking zone, reason, and optional plate. It does not require a full customer or vehicle record. Server code validates the supplied IANA zone and offset, rejects nonexistent daylight-saving times, resolves ambiguous times by the chosen offset, and calculates the UTC instant. The appointment stores that UTC instant and the selected zone ID, which may differ from the service location's zone; it does not store a separate local timestamp. On arrival, staff match or create customer/vehicle records and open exactly one linked visit without re-entering appointment details.
- A visit belongs to exactly one vehicle, customer, tenant, and immutable service location. Staff may read visits across their tenant; ordinary writes require assignment to that location. A user assigned to multiple locations selects an active location, visible throughout the UI.
- The vehicle drop-off person's name and phone are required for every intake. National ID and email are optional. The receiving staff member and timestamp come from the authenticated request and server clock. At closure, record the pickup person's name, delivering staff member, and server timestamp.
- After the first delivered visit, vehicle master data changes require a reasoned Tenant Admin amendment. Closed visits are read-only except for such amendments. Customer and vehicle history always shows the visit's actual service location.
- A move between locations is represented by closing the visit at location A with a reason and opening a linked visit at location B. Locations are deactivated, not deleted.

## Service work

- A visit can contain multiple operations. There is no visit owner, staff assignment, workstation management, or separate work board in V1. A filtered visit list shows open and historical work. Each operation, checklist change, media link, part entry, and correction records its actual actor and time.
- Maintenance operations use an administrator-published checklist revision. Mileage may suggest a template; a worker confirms the choice. Checklist items have `pending`, `done`, and `not_applicable` states. `not_applicable` needs an item reason. Notes, photos, and replaced parts belong to the overall maintenance operation, not individual checklist items.
- An untemplated operation needs a short title plus a note or photo. Replaced parts are optional in both operation types; V1 stores part name, quantity, and optional code without inventory, pricing, or invoicing.
- A Chief or a role granted `visit.close`/`visit.cancel` can close or cancel a visit. Closure needs a result summary, the pickup person's name, and an explanation for pending checklist items. Cancellation needs a reason. Closed records are locked.
- The user-facing timeline shows who did what, when, and a short localized description. A separate append-only audit log captures all successful writes, login events, permission changes, and platform support reads. Ordinary business-record reads are not audited. A business mutation, timeline entry, and audit entry commit together.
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
3. Deliver templates, maintenance and free operations, media/parts, closure, timeline, audit, and amendments.
4. Add mobile OCR confirmation, all three locales, desktop packages and platform package; pilot with one tenant/location, then the iOS pilot.

Acceptance must cover two-tenant isolation; assigned-location write denial and cross-location read; last-admin protection; immediate permission revocation; appointment-to-visit uniqueness; server-clock UTC timestamps and audit ordering when a device clock is wrong; UTC API output and effective-zone display; device-only time-zone settings, per-appointment and list overrides, service-location and customer-zone previews, cross-region day lists, daylight-saving gaps and overlaps, and UTC date-filter ranges; OCR success, correction, and failure; absent VIN and foreign plate; person/company customer histories; per-step actors; incomplete-checklist closure reasons; amendment and audit completeness; concurrent edits; shared media from two instances; backup restore; and TR/EN/ES UI.

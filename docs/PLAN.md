# Go Electric V1 plan

Status: agreed planning baseline. No application behavior is implemented yet.

This is the entry point for the product plan. The [screen flows](FLOWS.md), [database design](ERD.md), and [development and release workflow](WORKFLOW.md) are normative parts of this plan. A change to one of these decisions must update all affected documents in the same review.

## Product and delivery

- Build an online-only, multi-tenant SaaS for electric car and van service businesses. Pilot with one tenant and one location without hard-coding either limit.
- Build the staff client as an installable, responsive **Progressive Web App (PWA)** using **React + TypeScript + Vite**. The service worker caches only the static app shell and versioned assets for fast loading and installability; all business data remains online-only (no offline data sync or local business database).
- Ship the platform administrator interface as a **separate installable PWA** on the same domain under `/admin/` with its own manifest, build, deployment, platform identity, and server authorization path. Staff routes never expose platform administration.
- Provide Turkish, English, and Spanish UI and checklist template text. Staff-entered free text remains in its original language.
- The server application clock creates all automatic timestamps (`created_at`, `updated_at`, visit, handover, timeline, and audit) in UTC. Ordinary mutations send no client event time. APIs return UTC ISO 8601 timestamps with `Z`; apps display them in the device's local time. Appointments follow the same rule: staff pick a date and time in the device's local time, the client converts it to a UTC instant and sends only that instant, and the server stores it as is. Appointment day lists are requested as a UTC range computed by the client from the device's local day. No app-level time-zone setting or customer time-zone preference is needed in V1.
- Use a TypeScript/NestJS/Drizzle/PostgreSQL modular monolith. Separate domain rules and use cases from HTTP and persistence adapters. Use migrations and transactions. API instances are stateless and may run concurrently.
- Use a shared PostgreSQL database with tenant-scoped rows, composite tenant foreign keys, and PostgreSQL row-level security. A tenant can have many service locations. Customers and vehicles are shared among locations of the same tenant and are never shared across independent tenants.
- Store media behind a storage port. The first VPS deployment uses private files on a shared externally mounted HDD; an S3-compatible adapter is the later multi-host path. Keep database files, media, and backups on bind-mounted host paths (the mounted physical disk on the server). A backup job writes a daily compressed database dump to `backup/YYYY-MM-DD.sql.gz` on that disk; additionally back up the database and media off-site with encryption and test restores.
- Pilot the staff PWA on modern mobile and desktop browsers (installable via Web App Manifest and HTTPS) and deploy the separate platform admin PWA under `/admin/` on the same domain.
- Run the whole stack with Docker Compose locally and on the server; only the reverse proxy is exposed.
- License the source under the **GNU AGPL v3.0 or later** (`AGPL-3.0-or-later`). Because users reach the software over a network, operators of modified versions must offer their source to those users.

## People, vehicles, and locations

- A customer is a person or an organization. A person needs name and phone. An organization needs a company name and a primary contact's name and phone. Email, national ID, and tax registration number are optional.
- A vehicle has one current primary customer; customer association changes remain historical. A plate is required but is free text, including foreign plates. VIN is optional, with a warning when absent. Potential duplicate matches are shown but never merged automatically.
- An appointment may start with contact name, phone, a date and time, reason, and optional plate. It does not require a full customer or vehicle record. The client sends the chosen time as a UTC instant, which the server stores without time-zone conversion. On arrival, staff match or create customer/vehicle records and open exactly one linked visit without re-entering appointment details.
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
- Image capture supports mobile camera / file upload (`<input type="file" capture>` or file picker) with optional server-side OCR to propose a plate, VIN, or odometer reading. The user always confirms or corrects any candidate before save. When OCR is unavailable or fails, fall back immediately to manual entry. The source image is attached to intake. Speech-to-text and other AI features are excluded.

## Roles and administration

- Define a fixed, versioned permission catalog before default roles. Tenant Admins can create and edit their tenant's role-to-permission mappings; application logic never grants rights by role name alone.
- Reception and Technician begin with the same operational rights: appointment, customer, and pre-delivery vehicle management; intake and open visit updates; checklist and operation edits; media changes; and history reading. Chief begins with those rights plus visit close/cancel. The protected Tenant Admin role has every tenant permission, including user, role, location, template, settings, amendment, and audit management.
- Every tenant must retain at least one active Tenant Admin. Its protected role cannot be deleted or stripped of its required rights. Platform Admin is a separate identity, not a tenant role.
- A Tenant Admin creates users with an expiring temporary password and assigns roles and locations. First login requires a password change. A Tenant Admin manages only their own tenant.
- Platform Admin can provision tenants and their first Tenant Admin. Support access is reasoned, time-limited, read-only, and audited for every read. Platform administrators require strong MFA. Client-side navigation is never the authorization boundary.

## Explicit V1 exclusions

No speech-to-text, offline data mode / local sync, native mobile or desktop store apps, customer portal, inventory, prices, payment, invoicing, PDF service summary, workstation board, automatic work assignment, or historical paper import. These require separate decisions before implementation.

## Implementation order and acceptance

1. Establish tenant identity, memberships, protected administration, permission checks, RLS, migrations, and automated two-tenant isolation tests.
2. Deliver customer/vehicle search, minimal appointments, intake, handovers, and visit history.
3. Deliver templates, maintenance and free operations, media/parts, closure, timeline, audit, and amendments.
4. Add optional server-side OCR confirmation, all three locales, PWA installability/manifest/service-worker shell caching, and the separate platform admin PWA; pilot with one tenant/location on mobile and desktop browsers.

Slice 1 (identity and tenancy) is covered end to end by `e2e/tests/identity.spec.ts` (platform TOTP sign-in and tenant provisioning, tenant-admin first sign-in and password change, technician with two locations, permission-gated navigation, platform/staff token separation, refresh-cookie session without web storage) and, below the UI, by the integration suites under `apps/server/test/`. Its design is `docs/superpowers/specs/2026-12-30-slice-1-identity-tenancy-design.md`.

Slice 2 (front desk) is covered below the UI by `apps/server/test/front-desk/` (customers, vehicles, appointments, visits, history and `front-desk-isolation.int.test.ts` for cross-tenant `404`s and `wrong_location`), and its design is `docs/superpowers/specs/2026-12-31-slice-2-front-desk-design.md`. The staff screens (customers and vehicles, appointments, intake wizard, visits, history cards) are covered by Vitest suites beside each screen under `apps/staff/src/front-desk/` and by the end-to-end flow `e2e/tests/front-desk.spec.ts` (Reception books an appointment, receives the vehicle through the wizard, sees the masked national ID on the visit and the visit in the customer's history).

Slice 3a (checklist templates and revisions) is covered below the UI by `apps/server/test/db/templates-schema.int.test.ts` (freeze triggers, RLS, audit) and `apps/server/test/service-work/` (`templates.int.test.ts` for the draft, publish, new-draft, discard, archive and restore lifecycle, concurrent publish and edit, and `templates-isolation.int.test.ts` for cross-tenant `404`s and platform-token rejection). The Templates tab (Team page, `template.manage`) is covered by `apps/staff/src/team/templates-tab.test.tsx` and the end-to-end flow `e2e/tests/templates.spec.ts` (create, publish, new draft, publish revision 2 with revision 1 read-only; Reception sees no Team link). Its design is `docs/superpowers/specs/2027-01-01-slice-3a-templates-design.md`. 

Slice 3b (operations, checklist and parts) is covered below the UI by `apps/server/test/db/operations-schema.int.test.ts` (RLS, audit and the trigger that locks operations once the visit is not open), `apps/server/src/service-work/operations/suggestions.test.ts` (nearest-threshold suggestion) and `apps/server/test/service-work/` (`operations.int.test.ts` for maintenance and free operations, checklist states, parts, voids, closed and canceled visits, stale versions and concurrent changes, and `operations-isolation.int.test.ts` for cross-tenant `404`s). The visit detail "Work" section is covered by `apps/staff/src/front-desk/visits/work/work-section.test.tsx` and the end-to-end flow `e2e/tests/operations.spec.ts` (suggested maintenance operation, done and not-applicable items, a part added and voided, a free operation with a note, actors shown). Free operations take a title and a note in 3b; images arrive with slice 3c. Its design is `docs/superpowers/specs/2027-01-02-slice-3b-operations-design.md`. Slices 3c and 3d (media and closure, amendments and audit view) follow.

Acceptance must cover two-tenant isolation (`apps/server/test/tenant-admin/isolation.int.test.ts`); assigned-location write denial and cross-location read; last-admin protection (`apps/server/test/tenant-admin/last-admin.int.test.ts`, including the concurrent case); immediate permission revocation; appointment-to-visit uniqueness; server-clock UTC timestamps and audit ordering when a device clock is wrong; UTC API output and device-local display; appointment instants stored and returned as UTC and day-list ranges applied to UTC instants; OCR success, correction, and failure; absent VIN and foreign plate; person/company customer histories; per-step actors; incomplete-checklist closure reasons; amendment and audit completeness; concurrent edits; shared media from two instances; backup restore; and TR/EN/ES UI.

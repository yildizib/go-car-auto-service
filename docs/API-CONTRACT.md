# API contract foundation

The server exposes OpenAPI JSON at `/api/v1/openapi.json`; the generated document describes only implemented operations. These include public liveness/readiness checks, staff session operations under `/api/v1/staff/sessions`, authenticated tenant and location choices and selection validation under `/api/v1/staff/context`, tenant user administration under `/api/v1/staff/users`, customer and contact workflows under `/api/v1/customers`, maintenance templates under `/api/v1/templates`, and separate platform challenge, MFA verify, refresh, current-admin and sign-out operations under `/api/v1/platform/auth`. Staff session writes return separate opaque access and refresh tokens; only hashes are stored. Staff access tokens expire after 15 minutes and refresh sessions after 12 hours. Platform access tokens expire after 15 minutes and refresh sessions after 8 hours. Refresh rotates both tokens. Initial staff password change is mandatory before tenant selection or business access. The staff current-session route reports the forced-change state; it does not establish tenant authorization. Platform bearer tokens cannot authorize tenant-user routes, and tenant-user tokens cannot authorize platform routes. Each response carries a server-generated `X-Request-Id`; failure responses use `statusCode`, `message`, `requestId`, and `path`. Server errors do not expose internal details. Validation rejects unknown DTO fields; mutation DTOs never accept lifecycle actors or event times from clients.

The staff context operations are `GET /api/v1/staff/context/tenants`, `GET /api/v1/staff/context/tenants/{tenantId}/locations`, and `POST /api/v1/staff/context/selection` with decimal-string `tenantId` and `locationId`. All require a valid staff access token after mandatory password change. Choice responses contain only the caller's active tenant memberships and active assigned locations. Selection returns tenant and location names/IDs, not an actor ID or a new authorization token. A malformed ID or unknown request field is `400`; missing or expired authentication is `401`; forced password change or an unavailable assignment is `403`. These routes send `Cache-Control: no-store`. The server does not persist a selected tenant/location in the session: the client keeps it in memory and revalidates it on resume and before protected navigation. A later business endpoint must resolve the token-derived actor and selected tenant/location again and use the guarded tenant transaction for each write. That transaction locks the active session, membership, location grant, tenant, and location while rechecking expiry and revocation before work executes; it does not accept actor, tenant, or location authority from a client body. No business endpoint is exposed by this context issue.

The shared server scalar helpers validate positive PostgreSQL `bigint` IDs and versions as canonical decimal strings up to `9223372036854775807`; they never convert IDs through JavaScript `number`. Version comparison reports `409` for stale updates. The owning API issue must bind these helpers to each endpoint, document its precondition mechanism, and test concurrent writes. This foundation does not introduce a mandatory version header.

An appointment input must include seconds and an explicit `Z` or numeric offset; up to six fractional digits are preserved when converting to UTC. Calendar fields and offset are validated before conversion to a UTC instant. APIs return UTC ISO 8601 instants ending in `Z`; the client accepts up to six fractional digits and renders them in device-local time. The application server generates lifecycle and audit times; the appointment selection is not an event timestamp. Database timestamp adapters must preserve PostgreSQL microseconds instead of passing them through a millisecond-precision JavaScript Date. The Flutter core provides ID and timestamp helpers; staff authentication and in-memory tenant/location selection run through facade, service, and UI service layers.

Paginated business list operations accept canonical decimal `limit` and `offset`, defaulting to 25 and 0, bounded by 100 and 1,000,000 respectively. Their owning issue must define supported filters and a stable ordering with a unique tie-breaker. A `401`, `403`, or `409` uses the same error envelope.

The current and previous deployed client minor versions must remain supported within `/api/v1` during staggered updates. The current health contract is exercised without a required client-version header; full old-client compatibility requires actual versioned client artifacts and business operations and is not established by this foundation.

Future owning issues define and add OpenAPI operations for:

- Visits, handovers, operations, checklists, parts, and media.
- Trash for the remaining eligible record types.

Each such issue must define methods, routes, schemas, permission and location rules, validation and conflict responses, and tests alongside implementation. No operation is implied to exist by this inventory.

## Tenant user administration

The `/api/v1/staff/users` routes require a staff bearer token, `X-Tenant-Id` and `X-Location-Id` decimal-string headers, an active selection, and `user.manage`. All responses use `Cache-Control: no-store`. The directory is scoped to memberships in the selected tenant; it contains membership IDs, display names, status and versions, with active role and location grant IDs in detail responses. Password and token hashes are never returned.

| Method and path relative to `/api/v1/staff/users` | Operation |
| --- | --- |
| `GET /` | List memberships by ascending ID using `limit` and `offset`. |
| `GET /options` | List active role and location choices by ID and name. |
| `GET /{id}` | Read membership detail and assignments. |
| `POST /` | Create a new identity and membership from `login` and `displayName`; return its membership ID and generated temporary password. |
| `PATCH /{id}` | Update membership display name and active/inactive status. |
| `PUT /{id}/assignments/{kind}/{targetId}` | Grant or revoke a role or location assignment (`kind` is `role` or `location`). |
| `POST /{id}/credentials` | Issue a new temporary password to an eligible identity and revoke its existing sessions. |

Edits, assignments and credential resets require the current membership `version` in the request body. The server generates temporary passwords valid for 24 hours; their plaintext is returned only in the creation or reset response and the first sign-in requires a password change. Creation only provisions new identities: an unavailable global login returns a generic conflict, without disclosing its owner or tenant. Enrollment of an existing identity into another tenant is outside this flow, and resetting credentials for an identity with another tenant membership is rejected. Membership status changes are tenant-scoped. Last-admin protection and grant audit history remain enforced by the database. Stale versions, unavailable credentials and last-admin violations return `409`.

## Tenant role, location and settings administration

All `/api/v1/staff/administration` operations require an active staff bearer token and verified tenant/location selection in `X-Tenant-Id` and `X-Location-Id`. Responses use `Cache-Control: no-store`. Each operation checks its permission inside the scoped transaction.

| Method and relative path | Operation | Permission |
| --- | --- | --- |
| `GET /access` | Return the selected staff member's effective permission keys for refreshing navigation. | Verified selection |
| `GET /roles` | List nondeleted tenant roles by ascending ID. | `role.manage` |
| `GET /roles/catalog` | Return the fixed permission catalog keys. | `role.manage` |
| `GET /roles/{id}` | Read role name, status, protected flag and version. | `role.manage` |
| `GET /roles/{id}/permissions` | List active granted keys for a role. | `role.manage` |
| `POST /roles` | Create an active nonprotected role from its name. | `role.manage` |
| `PATCH /roles/{id}` | Change name and active/inactive status. | `role.manage` |
| `POST /roles/{id}/delete` | Soft-delete an unassigned nonprotected role with its current version. | `role.manage` |
| `PUT /roles/{id}/permissions/{key}` | Change a grant using `granted` and the current role version. | `role.manage` |
| `GET /locations` | List tenant locations, including inactive locations, by ascending ID. | `location.manage` |
| `GET /locations/{id}` | Read location name, status and version. | `location.manage` |
| `POST /locations` | Create an active location from its name. | `location.manage` |
| `PATCH /locations/{id}` | Change location name and active/inactive status. | `location.manage` |
| `GET /settings` | Read tenant name, default locale, status and version. | `tenant.settings` |
| `PATCH /settings` | Change tenant name and default locale (`tr`, `en`, `es`). | `tenant.settings` |

List responses wrap records or permission keys in `items`. All updates and grant changes use a decimal-string `version` precondition. Protected Admin role changes and stale versions return `409`. Regranting a revoked permission retains its original tuple identity. Locations are deactivated, never trashed; inactive locations cannot be selected for staff work. Tenant status is read-only in this flow. Successful changes are audited in the same transaction. Clients refresh effective permission keys and revalidate selected context after administration changes; each subsequent request still independently verifies access.

### Role trash

`POST /api/v1/staff/administration/roles/{id}/delete` accepts the current decimal-string `version` and returns `{id, version}`. The protected Tenant Admin role and roles with nonrevoked membership assignments are ineligible. Revoke assignments through tenant-user administration before deleting the role. Deletion preserves permission grants and assignment history and writes one `delete` audit event.

`GET /api/v1/trash/roles` lists deleted nonprotected roles in the selected tenant. It requires a valid location selection, `role.manage` and `trash.read`. It uses the common `limit` and `offset` bounds and orders entries by deletion time and ID descending. `GET /api/v1/trash/roles/{id}` returns one such role. Entries include UTC `deletedAt` and deletion actor `deletedBy`. Roles have no record location.

`POST /api/v1/trash/roles/{id}/restore` also requires `trash.restore` and the current decimal-string `version`. A conflicting nondeleted role name, nonrevoked assignment, protected role or stale/ineligible state returns `409`. Restore preserves role permission grants and revoked assignment history. It clears the deletion fields, records the current editor and one `restore` audit event, and returns `{id, version}`. Missing or foreign records return `404`. Responses use `Cache-Control: no-store`.

## Customer records

The `/api/v1/customers` routes require an active staff bearer token and selected tenant/location in `X-Tenant-Id` and `X-Location-Id`. Customer data is tenant-wide across locations. Read operations require `customer.read`; creation requires `customer.create`; edits and contact mutations require `customer.update` and a valid selected location. Responses use `Cache-Control: no-store`.

| Method and path relative to `/api/v1/customers` | Operation |
| --- | --- |
| `GET /` | List nondeleted customers by ascending ID, with optional `search`, `limit` and `offset`. |
| `GET /suggestions` | Return up to 25 possible matches for a nonblank `search` without merging records. |
| `GET /{id}` | Read a customer with nondeleted contacts ordered by ID. |
| `POST /` | Create a person or organization; an organization requires a primary contact in the same transaction. |
| `PATCH /{id}` | Update a customer with a decimal-string `version` precondition. |
| `POST /{id}/delete` | Soft-delete an eligible customer using its current version. Requires `customer.read` and `customer.delete`. |
| `POST /{id}/contacts` | Add a contact or assign a new primary contact. |
| `PATCH /{id}/contacts/{contactId}` | Update a contact with its current decimal-string `version`. |

Search matches names and phone numbers of customers and nondeleted contacts case-insensitively. National and tax IDs are accepted as optional write fields but excluded from list, suggestion and detail responses; omission on update preserves stored values. The person form requires first name, last name and phone; the organization form requires its name and exactly one nondeleted primary contact with name and phone. Existing primary-contact reassignment is atomic. Missing accessible records return `404`; malformed data returns `400`; stale versions and incompatible primary-contact changes return `409`. IDs and versions remain decimal strings.

### Customer trash

Deleting a customer requires a body containing the current decimal-string `version`. A current association to a nondeleted vehicle, a nondeleted scheduled appointment or an open visit anywhere in the tenant blocks deletion with `409`. Deletion retains contacts, ended associations and visit/appointment history. It hides the customer from ordinary operations and returns `{id, version}`.

`GET /api/v1/trash/customers` returns `{items}` of deleted customers within the selected tenant, ordered by deletion time and ID descending, using the common `limit` and `offset` bounds. `GET /api/v1/trash/customers/{id}` returns one deleted customer with its nondeleted contacts. Entries include UTC `deletedAt` and the deletion actor `deletedBy`; neither endpoint exposes national or tax IDs. Both require a valid location selection and `customer.read`, `customer.delete` and `trash.read`. Customers have no record location.

`POST /api/v1/trash/customers/{id}/restore` also requires `trash.restore` and the current decimal-string `version`. An organization must still have a nondeleted primary contact. Restoration clears the deletion pair, sets the last editor pair, returns `{id, version}` and emits one audit event. Stale versions or an ineligible state return `409`; missing and foreign customer IDs return `404`. Responses use `Cache-Control: no-store`.

## Vehicles and primary-customer associations

The `/api/v1/vehicles` routes require an active staff bearer token and verified selected tenant/location. Vehicle data and committed delivery history are tenant-wide across locations. Reads require `vehicle.read`, creation requires `vehicle.create`, and ordinary changes require `vehicle.update_open` and the assigned selected location. Responses use `Cache-Control: no-store`.

| Method and relative path | Operation |
| --- | --- |
| `GET /` | List nondeleted vehicles by ascending ID, optionally matching plate or VIN using `search`, `limit` and `offset`. |
| `GET /{id}` | Return vehicle detail, `delivered` state and effective-dated customer associations ordered newest first. |
| `POST /` | Create a vehicle and its first primary-customer association atomically. |
| `PATCH /{id}` | Update vehicle master data before its first delivered visit. |
| `POST /{id}/amend/preview` | Compare current and proposed master data for a delivered vehicle. |
| `POST /{id}/amend` | Amend the delivered vehicle's master data with a mandatory reason. |
| `POST /{id}/customer` | End the current association and create the new one in the same transaction. |

Creation accepts `vehicle` (plate, optional plate country, VIN, make and model, active/inactive status) and `customerId`. Updates accept the current vehicle `version` and `vehicle`; reassociation accepts `version` and `customerId`. Plates are free text and nonunique. VIN is optional; nondeleted VIN conflicts return `409`. Search supplies possible matches without merging, ignoring case for plate and VIN and whitespace in VIN. The association history includes decimal-string IDs, customer IDs, UTC `validFrom` and nullable `validTo` with six fractional digits; a null end identifies the current customer. Association transitions must advance the effective time and are atomic with version checks and audit events. Once a committed pickup exists at any tenant location, `delivered` is true and ordinary updates and reassociations return `409`.

Both delivered-vehicle amendment routes require `vehicle.read` and `vehicle.amend_delivered` in an assigned active location of the vehicle's tenant. Delivery can have occurred at another location. Send the current decimal-string `version` and the full `vehicle` master-data object, as with ordinary update. Preview returns `200` with `{ id, version, currentVehicle, proposedVehicle }` and `Cache-Control: no-store`. It neither writes nor reserves the version. Both routes reject unchanged or invalid proposals with `400`, missing permission or assignment with `403`, an invisible vehicle with `404`, and stale or undelivered vehicles with `409`.

Submit also requires a nonblank `reason` of at most 5,000 code points after trimming. It rechecks the version and delivered state under the vehicle lock, returns `200` with the updated vehicle and incremented version, and writes the before/after audit event in the same transaction. VIN uniqueness is enforced on submit. Customer associations and historical visit snapshots are preserved.

The vehicle mutation transaction locks the vehicle row before checking delivered history. GE-208/209 delivery must acquire the same vehicle lock before locking the visit or inserting pickup, hold it through commit and recheck visit and vehicle/customer invariants after waiting. That future workflow must verify pickup-versus-edit concurrency before it is delivered.

### Vehicle trash

`POST /api/v1/vehicles/{id}/delete` requires `vehicle.read`, `vehicle.delete`, a valid location selection and a body containing the current decimal-string `version`. Deletion returns `409` for a delivered vehicle, a vehicle on an open visit or a vehicle on a nondeleted scheduled appointment anywhere in the tenant. It preserves customer associations and historical references, writes a `delete` audit event and returns `{id, version}`.

`GET /api/v1/trash/vehicles` lists deleted vehicles for the selected tenant in `{items}`, ordered by deletion time then ID descending. It uses the common `limit` and `offset` bounds. `GET /api/v1/trash/vehicles/{id}` also returns delivery state and effective-dated customer associations. The reads expose UTC `deletedAt` and deletion actor `deletedBy` and additionally require `trash.read`. Vehicles have no record location.

`POST /api/v1/trash/vehicles/{id}/restore` also requires `trash.restore` and the current decimal-string `version`. A delivered vehicle is ineligible. An active vehicle requires a current association to a nondeleted customer; a retained current association must still point to a nondeleted customer even for an inactive vehicle. A nondeleted vehicle with the same normalized VIN in that tenant blocks restoration. A stale version, ineligible state or VIN conflict returns `409` and leaves the row deleted. Successful restore returns `{id, version}` and writes one `restore` audit event. Unavailable or foreign records return `404`; all trash responses use `Cache-Control: no-store`.

## Appointments

The `/api/v1/appointments` routes require a staff bearer token and active tenant/location selection in `X-Tenant-Id` and `X-Location-Id`. Reads are restricted by tenant/location access; writes target the selected location. Responses use `Cache-Control: no-store`.

| Method and relative path | Operation | Permission |
| --- | --- | --- |
| `GET /` | List nondeleted appointments by ascending scheduled time and ID; optional `locationId`, inclusive `from`, exclusive `to`, `limit` and `offset`. | `appointment.read` |
| `GET /{id}` | Read an accessible appointment. | `appointment.read` |
| `POST /` | Create a scheduled appointment at the selected location. | `appointment.create` |
| `PATCH /{id}` | Update a scheduled appointment with its current version. | `appointment.update` |
| `POST /{id}/cancel` | Cancel a scheduled appointment with its current version. | `appointment.cancel` |
| `POST /{id}/delete` | Soft-delete an unconverted scheduled appointment at the selected location with its current version. | `appointment.read` and `appointment.delete` |

Creation and edit wrap fields in `appointment`: `contactName`, `contactPhone`, `reason`, `scheduledAt` and optional `plateHint`, `customerId`, `vehicleId`. Edit, cancel and delete accept a decimal-string `version`. The client submits offset-bearing date/time with seconds; stored and returned instants preserve UTC microseconds. Date filters use the same scalar contract. Creation and update metadata are server-generated. Optional linked records must be accessible and nondeleted. Canceled or converted records cannot be edited, canceled again or deleted; stale versions and incompatible state return `409`. Unavailable records return `404`, including rows hidden by location policy; permission or selection denial returns `403`. Ordinary editing is restricted to the selected location. Appointment conversion uses the intake operation below.

### Appointment trash

Deleting an erroneous appointment returns `{id, version}` and writes a `delete` audit event. The row stays `scheduled` but is hidden from ordinary reads and intake while deleted.

`GET /api/v1/trash/appointments` returns `{items}` of deleted appointments at the selected tenant and location, ordered by deletion time then ID descending. It accepts the common `limit` and `offset` bounds. `GET /api/v1/trash/appointments/{id}` returns one deleted appointment. Both require `appointment.read`, `appointment.delete` and `trash.read`. Entries include UTC `deletedAt` and deletion actor `deletedBy` in addition to the appointment fields.

`POST /api/v1/trash/appointments/{id}/restore` also requires `trash.restore` and the current decimal-string `version`. Restoration requires a still-deleted, unconverted scheduled appointment with available linked customer and vehicle records, if any. A stale version, ineligible state or unavailable reference returns `409` and leaves the row deleted. Success clears deletion metadata, returns `{id, version}` and writes one `restore` audit event without changing the schedule, location or links. Missing, foreign and out-of-location trash records return `404`. Trash responses use `Cache-Control: no-store`.

## Appointment arrival and direct intake

The `/api/v1/intake` routes use a staff bearer token, `X-Tenant-Id` and `X-Location-Id` decimal-string headers, and verified active selection. Responses use `Cache-Control: no-store`.

| Method and relative path | Operation | Permission |
| --- | --- | --- |
| `GET /appointments/{id}/preview` | Read appointment contact, complaint, matching hints and conversion availability. | `appointment.read` |
| `GET /preview?customerId={id}&vehicleId={id}` | Resolve the active customer and vehicle pair and confirm the current association for review. | `visit.create`, `customer.read`, `vehicle.read` |
| `POST /` | Open a visit and record drop-off, optionally converting a scheduled appointment. | `visit.create`; also `appointment.update` for conversion |

Appointment preview returns `appointmentId`, `version`, `locationId`, nullable `customerId` and `vehicleId`, `contactName`, `contactPhone`, `complaint`, nullable `plateHint`, and `canConvert`. A readable appointment at another location has `canConvert: false`; the staff member explicitly uses direct intake without linking or modifying that appointment. Customer and vehicle matching and creation reuse the corresponding master-record APIs. Pair preview returns `customerId`, `vehicleId`, `customerName`, `plate` and the selected `locationId`; it does not reserve records.

Creation accepts `customerId`, `vehicleId`, nonblank `complaint`, either `odometerKm` (nonnegative integer) or nonblank `odometerUnavailableReason`, and `dropOff` with nonblank `name` and `phone`, optional `nationalId` and `email`. Linked arrival requires both `appointmentId` and `appointmentVersion`; direct intake omits both. The server rechecks the pair and permissions inside one verified transaction, locks the vehicle before visit creation, records snapshots and server actor/time, inserts exactly one visit and drop-off handover, and converts the appointment at its own location with the expected version. All changes and audit events commit together or roll back. Creation returns `id`, `version`, `locationId`, `customerId`, `vehicleId`, nullable `appointmentId`, `status: "open"` and UTC microsecond-precision `createdAt`. Optional handover personal fields are excluded from the normal response; authorized tenant audit inspection remains subject to its existing policy.

Invalid input returns `400`, permission or selection denial or readable wrong-location conversion returns `403`, unavailable records return `404`, and stale appointments or incompatible current customer/vehicle associations return `409`. Clients do not automatically replay a mutation whose outcome is uncertain. Media/OCR and visit closure belong to their subsequent issues.

### Intake capture confirmation

The walk-in intake preview includes the resolved vehicle's `vin`, or `null` if none is recorded, under its existing vehicle-read permission.

After creating the intake visit and optionally [uploading its private intake image](#visit-intake-media), staff can `POST /api/v1/intake/{visitId}/captures`. This requires `visit.read`, `vehicle.read`, and `visit.create` in the selected location. Image upload also requires the existing `media.add` permission. Capture confirmation does not overwrite visit or vehicle fields; those fields are saved by their existing authorized intake and vehicle APIs.

The request contains `fieldName` (`plate`, `vin`, or `odometer`), a decimal-string `assetId` when a source exists, `confirmedValue`, and `decision`:

| Decision | `ocrCandidate` and source |
| --- | --- |
| `manual` | Candidate omitted or null. A same-visit intake image is optional. |
| `confirmed` | Candidate equals the trimmed confirmed value and requires a same-visit intake image. |
| `corrected` | Candidate differs from the trimmed confirmed value and requires a same-visit intake image. |

Values and candidates are at most 500 characters. The odometer value is a canonical decimal string for a nonnegative PostgreSQL integer. The confirmed plate must match the visit's saved plate, the VIN its vehicle's saved VIN, and the odometer the visit's saved odometer. An absent VIN or odometer can remain absent. A provided asset must have an active intake link on that visit; no operation or other visit's asset is accepted.

Success returns `200` with the capture `id`, `visitId`, field, decision, candidate, value, source asset, UTC `createdAt` and `createdBy`. A concurrent or later exact replay by the original actor returns the same capture and creates no additional audit event. A new confirmation on a closed or canceled visit, conflicting capture or mismatch with saved data returns `409`. Missing or out-of-scope visits or source links return `404`; invalid input returns `400`. Successful confirmation records one `intake.capture.confirm` event. Responses use `Cache-Control: no-store`.

## Service visits

The `/api/v1/visits` routes use staff bearer authentication and verified `X-Tenant-Id` and `X-Location-Id` headers. Responses use `Cache-Control: no-store`. `visit.read` permits tenant-wide reading, including visits at locations other than the selected location. Editing additionally requires `visit.update_open` and the visit's actual location as the assigned active location.

| Method and relative path | Operation |
| --- | --- |
| `GET /` | List open, closed and canceled visits in descending opening time and ID order; optional `locationId`, `status`, inclusive `from`, exclusive `to`, `limit` and `offset`. |
| `GET /{id}` | Read visit and handover detail. |
| `PATCH /{id}` | Update open intake complaint and odometer information using the expected decimal-string `version`; return updated detail. |
| `POST /{id}/close` | Record pickup and close an open visit; return updated detail. Requires `visit.close`. |
| `POST /{id}/amend/preview` | Compare the existing and proposed result summary without changing the visit. Requires `visit.amend_closed`. |
| `POST /{id}/amend` | Correct the result summary of a closed visit with a reason; return updated detail. Requires `visit.amend_closed`. |
| `POST /{id}/transfer` | Close the source and open a linked visit at a distinct destination in one transaction; return `{ source, destination }` with HTTP `200`. |
| `POST /{id}/cancel` | Cancel an open visit with a reason; return updated detail. Requires `visit.cancel`. |

List responses contain `items` with `id`, `version`, `locationId`, `customerId`, `vehicleId`, `customerName`, `plate`, `status`, `createdAt` and nullable `closedAt`. The name and plate are the visit's historical snapshots. Date filters apply to `createdAt` (opening time) and use offset-bearing instants; the range must increase. Pagination follows the common bounds and can shift on concurrent inserts. All lifecycle instants are returned in UTC with six fractional digits.

Detail adds nullable `appointmentId`, `previousVisitId`, `odometerKm`, `odometerUnavailableReason`, `resultSummary`, `pendingItemsReason`, `cancellationReason`, `transferReason`, `updatedAt`, and the `complaint` and `handovers` fields. Handovers project only `kind`, `personName`, nullable `personPhone` and `createdAt`; national ID, email, internal actor IDs and raw audit fields are excluded. Operation, media and timeline presentation are completed by their owning issues.

Visit detail also returns `locationName` for the visit's actual location and `nextVisitIds`, an array of decimal-string IDs ordered by ID (empty when no visit points to this one). Use `previousVisitId` and `nextVisitIds` to open linked details with the same selected staff context, including from a filtered customer or vehicle history page.

### Closed visit result amendments

`POST /api/v1/visits/{id}/amend/preview` accepts the current decimal-string `version` and proposed `resultSummary` (nonblank after trimming, at most 5,000 code points). It requires `visit.read` and `visit.amend_closed` with the visit's actual location selected and assigned. It returns `200` with `{ id, version, currentResultSummary, proposedResultSummary }` and `Cache-Control: no-store`. The current summary is nullable for older records. The preview rejects an unchanged summary, a stale version or a non-closed visit, and never changes the visit or writes an audit event. A reason is required only when submitting the amendment. Preview does not reserve the version: submit rechecks access, state and version.

`POST /api/v1/visits/{id}/amend` accepts `version` (the current decimal-string version), `resultSummary`, and `reason`. Both text fields must be nonblank after trimming and at most 5,000 code points. The request requires `visit.read` and `visit.amend_closed` with the visit's actual location selected and assigned. The server returns `200` with updated visit detail and the existing request ID header. Status, location, original closure time, and handovers are preserved; the version advances. The trigger records the old and new row values, reason, actor, and request ID in the same transaction.

Invalid input or an unchanged result summary returns `400`, a missing session `401`, missing permission or wrong location `403`, an invisible visit `404`, and a stale version or non-closed visit `409`. Ordinary visit edits remain limited to open visits.

### Transfers between locations

Select the source visit's actual location in `X-Location-Id`. The caller needs `visit.read`, `visit.close` at the source, and `visit.create` at a distinct active destination assigned to the caller in the same tenant.

The body accepts the current decimal-string `version`, decimal-string `destinationLocationId`, nonblank `reason`, `resultSummary`, `pickupName`, and optional `pendingItemsReason` (required when checks remain pending). The required `intake` object contains `complaint`, one of `odometerKm` or `odometerUnavailableReason`, `dropOffName`, and `dropOffPhone`. The server supplies timestamps and staff identity.

The source keeps its original location and receives a pickup handover and immutable closure time. The destination starts open with a drop-off handover, the source's customer and vehicle, `previousVisitId`, and `transferReason`. Both results have the visit detail shape. The audit events share one request ID and retain their respective locations. Invalid input or the same location returns `400`; missing permissions or an unavailable destination returns `403`; an invisible source returns `404`; a stale version or non-open source returns `409`. A failed write rolls back both visits, handovers, and audit events.

### Customer and vehicle history

Each list returns `{ "items": [...] }` with `Cache-Control: no-store`. All require an active staff bearer and valid `X-Tenant-Id` and `X-Location-Id` headers. The selected location authorizes the context; it does not restrict the result to that location.

| Method and path | Required permissions |
| --- | --- |
| `GET /api/v1/customers/{id}/history/visits` | `history.read`, `customer.read`, `visit.read` |
| `GET /api/v1/vehicles/{id}/history/visits` | `history.read`, `vehicle.read`, `visit.read` |
| `GET /api/v1/customers/{id}/history/associations` | `history.read`, `customer.read`, `vehicle.read` |
| `GET /api/v1/vehicles/{id}/history/associations` | `history.read`, `customer.read`, `vehicle.read` |

All lists accept `limit` (1–100, default 25) and `offset` (0–1,000,000, default 0). Visit lists match the customer or vehicle recorded on the visit regardless of any later vehicle reassociation. They sort by visit creation time and ID descending. Optional `locationId` matches the actual service location; optional `status` accepts `open`, `closed` or `canceled`. The optional `from` (inclusive) and `to` (exclusive) filters apply to visit creation time and require an explicit UTC offset or `Z`. A visit row returns both master IDs, the intake customer and plate snapshots, the actual location's ID and name, and deletion flags for the referenced master rows. Use its ID with the existing visit detail, operation and timeline routes.

Association lists sort by `validFrom` and ID descending. Omit `state` for both current and prior links, or send `state=current` (null `validTo`) or `state=prior` (non-null `validTo`). Rows return the IDs, display name and kind of the customer, plate of the vehicle, UTC effective dates, and deletion flags. These are limited reference projections; they do not return deleted contact or identity fields. A missing, deleted or foreign root returns `404`; a valid root with no matches returns an empty `items` list. Invalid filters return `400`.

`GET /api/v1/visits/{visitId}/timeline` and `GET /api/v1/visits/{visitId}/timeline/{requestId}` require both `visit.read` and `history.read` in a valid active context. Same-tenant cross-location visit reads remain permitted. The list groups events within the tenant and visit by request ID, orders actions by their latest UTC microsecond timestamp and greatest event ID descending, and returns `items` and nullable `nextCursor`. It accepts `from`, `to`, `limit` and opaque `cursor`; the continuation is bound to the tenant, visit and normalized date filters. A newer insertion does not shift a continuation boundary. Each request rechecks authorization. Invalid cursors or filters return `400`; unauthorized context returns `403`, and unavailable or cross-tenant visits return `404`. Detail returns the grouped allowlisted events, actor snapshots and UTC event times.

Maintenance operations use `GET` and `POST /api/v1/visits/{visitId}/operations`, `GET` and `PATCH /api/v1/visits/{visitId}/operations/{operationId}`, and `PATCH /api/v1/visits/{visitId}/operations/{operationId}/items/{itemId}`. Reads require `visit.read` and remain tenant-wide. Creation requires `operation.create` and `checklist.apply` and a worker-selected published `revisionId`. Note edits require `operation.update_open`; checklist edits require `checklist.update` and both operation and item versions. Every write requires an open visit at the selected active location. A stale version returns `409`; `not_applicable` requires a reason. The returned ordered item labels are immutable TR/EN/ES snapshots, and actors and timestamps are server-assigned.

Free operations share the collection and detail routes, tenant-wide `visit.read` rule and open-visit write guard. `POST` accepts `{"kind":"free","title":"Inspection","note":"Checked seals"}` with `operation.create`; use the [photo-only upload route](#operation-media) when creating without a note. `PATCH` accepts `{"version":"1","title":"Inspection","note":"Replaced seal"}` with `operation.update_open`; the `note` field may be null or blank only while a current image remains linked. No checklist grant is required. Title and any nonblank note are trimmed, contain no NUL and fit 120 and 5,000 Unicode code points respectively. A free operation has `templateRevisionId: null` and detail has `items: []`. The server assigns the actual actor and UTC time for each contribution. Invalid bodies return `400`, missing authentication `401`, permission or location denial `403`, unavailable or foreign records `404`, and a stale version or non-open visit `409`.

Visit editing accepts `version`, nonblank `complaint`, and either nonnegative integer `odometerKm` or nonblank `odometerUnavailableReason`. The verified transaction checks both permissions, locks the vehicle before the visit, rechecks actual location, open state and version, and commits the new version, server update metadata and audit event together. Visit location, associations, snapshots and handovers remain unchanged.

Close and cancel require `visit.read` in addition to their action permission, the visit's actual assigned location and its expected decimal-string `version`. Close accepts a nonblank `resultSummary` and `pickupName`; `pendingItemsReason` is required when any checklist item on an active operation is pending. A single transaction records the authenticated delivering staff member, one pickup handover, and the server UTC closure instant. Cancel accepts a nonblank `reason`, leaves `closedAt` null and creates no pickup. Text is trimmed and rejects NUL; pickup names are limited to 200 Unicode code points, and summaries and reasons to 5,000. Client-supplied actor and event time are rejected. Closed and canceled visits remain readable and reject ordinary writes.

Invalid input returns `400`, missing authentication `401`, permission or selected-location denial `403`, unavailable or cross-tenant IDs `404`, and stale versions or non-open visits `409`. Clients must reload after conflicts or uncertain mutation outcomes before deciding whether to submit again. Transfer and reasoned historical amendments belong to separate issues.

Checklist timeline events expose the allowlisted `pending`, `done` and `not_applicable` status values. The ordinary timeline omits the free-text not-applicable reason.

### Operation trash

`POST /api/v1/visits/{visitId}/operations/{operationId}/void` requires `visit.read` and `operation.void_open`, an open visit at the selected location, and a current decimal-string `version`. It soft-deletes the operation, returns `{id, version}`, and records a `delete` audit event. Checklist snapshots, parts and media links retain their existing state and are hidden from ordinary operation access while the operation is voided.

`GET /api/v1/trash/operations` and `GET /api/v1/trash/operations/{id}` also require `trash.read`. The list returns `{items}` for voided operations in the selected tenant and location, ordered by deletion time and ID descending with the common `limit` and `offset` bounds. Entries include the operation fields, `locationId`, `deletedAt` (UTC) and `deletedBy` (actor ID).

`POST /api/v1/trash/operations/{id}/restore` also requires `trash.restore` and accepts the current decimal-string `version`. It rechecks the open visit and the operation's deleted state under lock. Free work must still have a note or an active image. Success clears the deletion pair, sets the last editor pair, returns `{id, version}`, and records a `restore` audit event. Stale versions, non-open visits and ineligible operations return `409`; missing or out-of-scope trash records return `404`. Responses use `Cache-Control: no-store`.

### Operation parts

Under `/api/v1/visits/{visitId}/operations/{operationId}`, `GET /parts` returns `{items}` in ascending ID order and accepts the common `limit` and `offset` bounds. This read requires `visit.read` and excludes voided parts. `POST /parts` adds a part and `PATCH /parts/{partId}` edits it. Both require `operation.update_open`; edits include the current decimal-string part `version`. Inputs are `name`, optional nullable `code` and `quantity`. Text is trimmed and limited to 120 Unicode code points; `name` cannot be blank. Quantity is a positive decimal string with up to 18 integer and 6 fractional digits, without exponent notation. These records have no inventory, pricing or invoicing effect.

`POST /parts/{partId}/void` accepts the current `version` and requires `operation.void_open`. It returns the part `id` and new `version`; the soft deletion is audited with the actual actor and server time. Every mutation requires `visit.read` and an open visit at the active location. Invalid input returns `400`, unauthenticated requests `401`, permission or wrong-location denial `403`, unavailable or foreign records `404`, and stale or non-open writes `409`. Create and edit responses include `id`, `operationId`, `name`, `code`, `quantity`, `version`, and server actor and UTC timestamps for creation and the latest edit.

### Operation-part trash

`GET /api/v1/trash/operation-parts` returns `{items}` with only voided parts at the active tenant and selected location, ordered by deletion time and then ID descending. It uses the common `limit` and `offset` bounds. `GET /api/v1/trash/operation-parts/{partId}` returns one such part. Each entry includes the ordinary part fields plus `visitId`, `locationId`, `deletedAt` (UTC), and `deletedBy` (actor ID). Both calls require `visit.read`, `operation.void_open`, and `trash.read`.

`POST /api/v1/trash/operation-parts/{partId}/restore` also requires `trash.restore`. It accepts the current decimal-string `version`, rechecks the open visit and active parent operation in the write transaction, and returns the active part with the new version. Restoration clears the deletion pair, sets the last editor pair, and emits one immutable `restore` event. Invalid input is `400`, missing authentication is `401`, missing permission is `403`, and records outside the active tenant/location are `404`. A stale version, already restored part, or no longer eligible parent returns `409` and leaves the record unchanged. All trash responses use `Cache-Control: no-store`.

## Operation media

Paths below extend `/api/v1/visits/{visitId}/media`. Reads require `visit.read` and a live operation on the requested visit. Writes additionally require an open visit at the selected active location.

| Endpoint | Contract |
| --- | --- |
| `POST /free-operation` | Atomically create a free operation and its initial image. Requires `operation.create` and `media.add`. The body is validated raw JPEG/PNG; `X-Operation-Title` carries the percent-encoded UTF-8 title. |
| `POST /operations/{operationId}` | Upload validated raw JPEG/PNG under `media.add`. |
| `GET /operations/{operationId}` | List active image links. Each item adds `operationId` to the intake media response fields. |
| `GET /operations/{operationId}/{linkId}/content` | Retrieve verified private bytes; accepts `download=true`. |
| `POST /operations/{operationId}/link` | Under `media.add`, link an existing active image via `{sourceLinkId}` from the same visit. Returns `{id, version}`; repeats reuse the existing active link. |
| `POST /operations/{operationId}/{linkId}/void` | Under `media.void_open`, soft-delete the link using `{version}`, returning `{id, version}`. Other links to the same asset still work. |

### Operation media link trash

`GET /api/v1/trash/media-links` returns `{items}` for voided operation media links in the selected tenant and location, sorted by deletion time and ID descending. It accepts the common `limit` and `offset` bounds. `GET /api/v1/trash/media-links/{id}` returns one such link. Entries contain `id`, `version`, `visitId`, `locationId`, `operationId`, `assetId`, `deletedAt` (UTC) and `deletedBy` (actor ID). These routes require `visit.read`, `media.void_open` and `trash.read`. They do not expose media bytes or storage keys. Intake links are outside this flow.

`POST /api/v1/trash/media-links/{id}/restore` also requires `trash.restore` and the current decimal-string `version`. It rechecks the open visit, active parent operation and image asset, and whether another active link already connects that image to the operation. On success it restores the same link, updates the editor and version, and records one `restore` audit event without rewriting the file. It returns `{id, version}`. Stale versions, already restored links and failed eligibility checks return `409` without changing the link; unavailable or out-of-scope links return `404`. All three endpoints send `Cache-Control: private, no-store`.

### Operation media uploads

Raw uploads require a lowercase UUID `Idempotency-Key` scoped to the visit. A first upload returns `201`, an identical replay `200`. Reusing a key with different bytes or target, a voided link, or a photo-only title that no longer matches returns `409`. The photo-only response includes the created `operationId`. The private file and the database transaction follow the same validation and reconciliation rules as intake media. Validate the note-or-image rule while holding the visit write lock: note removal and the last-image void cannot both commit. A stale link version, invalidated upload replay, last-image void on a free operation without a note, or a non-open visit returns `409`. A link on a different visit or tenant returns `404`.

## Visit intake media

The `/api/v1/visits/{visitId}/media` routes use staff bearer authentication and verified `X-Tenant-Id` and `X-Location-Id` headers. Reads require `visit.read` and apply tenant-wide visit visibility. Upload additionally requires `media.add`, an open visit and selection of its actual assigned location.

| Method and relative path | Operation |
| --- | --- |
| `POST /` | Upload raw `image/jpeg` or `image/png` content up to 10 MiB with a canonical lowercase UUID `Idempotency-Key`; create the asset and intake link atomically. |
| `GET /` | List active, nondeleted intake media links in ascending link ID order as `{items: [...]}`. |
| `GET /{linkId}/content` | Retrieve verified original bytes for a link on the requested visit; `download=true` uses attachment disposition, otherwise inline. |

The upload and list item representation is `id` (link ID), `version`, `visitId`, `assetId`, `mimeType`, numeric integer `sizeBytes`, lowercase `sha256`, and UTC microsecond-precision `createdAt`. IDs and versions are canonical decimal strings; internal storage keys and filesystem paths are excluded. Creation returns `201`; an identical same-key replay returns `200` with the existing link. A same-key mismatch or deleted link yields `409`. Replay requires the current upload permissions and open visit state.

The server authorizes before consuming the raw request stream, checks the compressed size while receiving it, validates the decoded format, and rechecks the staff session, permissions, location and visit state inside the write transaction. The private storage file and database metadata use the commit-outcome and reconciliation guarantees in [media storage](MEDIA-STORAGE.md). No arbitrary existing-asset link operation is exposed; confirmed capture provenance and operation media belong to their owning issues.

Invalid IDs, keys or empty input return `400`; unauthenticated or forbidden access returns `401`/`403`; unavailable IDs, cross-tenant rows or uploads at a different actual location return `404`; closed/canceled visits and conflicting replay return `409`; excess size `413`; invalid or unsupported content `415`; storage/integrity or uncertain commit failures `503`. Content responses include stored MIME, exact length, private no-store caching, nosniff and a generic disposition filename. The client retries an attachment explicitly with the same key and bytes only after verified visit creation; it never replays visit creation to recover a failed attachment.

## Maintenance templates

The `/api/v1/templates` routes require a staff bearer token, `X-Tenant-Id` and `X-Location-Id` decimal-string headers, and an active selection. Reads use the verified read-only tenant scope; writes use the authenticated tenant write scope. Administration requires `template.manage`; published revision selection requires `checklist.apply`. Responses use `Cache-Control: no-store`.

| Method and path relative to `/api/v1/templates` | Operation |
| --- | --- |
| `GET /` | List nondeleted templates by ascending ID. |
| `GET /{id}/revisions` | List nondeleted revisions by descending revision number and ID. |
| `GET /revisions/{id}` | Read revision, template, ordered items and audit-derived publication time. |
| `GET /published` | List published choices by ascending revision ID; optional `mileageKm` determines the suggestion flag. |
| `GET /published/{id}` | Read a published revision and its items. |
| `POST /` | Create a template and its first draft. |
| `POST /{id}/revisions` | Create another draft with the current template version. |
| `PATCH /revisions/{id}` | Edit a draft with the current revision version. |
| `POST /revisions/{id}/publish` | Publish the current draft version; freeze the revision and its items. |
| `POST /revisions/{id}/delete` | Soft-delete an eligible draft using its current version. |

List responses contain `items` and accept the common `limit` and `offset` bounds. Draft input contains `title` and ordered `items` with nonblank `tr`, `en`, and `es` labels, and an optional nonnegative integer `suggestAtKm`. Creation also accepts the template `code`. Mutation preconditions use a decimal-string `version` in the body. Stale versions, duplicate codes and invalid state transitions return conflicts. Mileage suggestions do not select a revision automatically; published revisions and existing operation copies remain unchanged.

### Draft template revision trash

`GET /api/v1/trash/template-revisions` returns `{items}` containing the selected tenant's deleted drafts, with `deletedAt` in UTC and `deletedBy` as the deletion actor ID. It uses the common `limit` and `offset` bounds and sorts by deletion time and ID descending. `GET /api/v1/trash/template-revisions/{id}` returns one deleted draft. Both require `template.manage` and `trash.read` with a valid staff selection. Drafts are tenant-wide and have no record location. Active and published revisions are excluded.

`POST /api/v1/trash/template-revisions/{id}/restore` also requires `trash.restore` and a body containing the current decimal-string `version`. It restores only a deleted draft with a nondeleted parent template and no active revision occupying the same number. A stale version, ineligible state or occupied number returns `409`; an unavailable or foreign revision returns `404`. Success clears both deletion fields, sets the latest editor fields, increments the version and emits one `restore` audit event. The revision number and checklist items are preserved. All three routes send `Cache-Control: no-store`.

## Tenant audit inspection

`GET /api/v1/audit` lists the selected tenant's immutable audit events and `GET /api/v1/audit/{id}` returns one event. Both require an active staff bearer token, `X-Tenant-Id`, `X-Location-Id` and `audit.read` in the verified read-only tenant scope. The selected location establishes access; the stream includes the entire tenant, optionally filtered by location. Global sign-in and platform security events with no tenant are excluded. Tenant-scoped platform support-read events are included. Responses use `Cache-Control: no-store`.

The list accepts `actorId`, `locationId`, `subjectType`, `subjectId`, `action`, `reason`, `requestId`, `from`, `to`, `before`, `after`, `limit` and `offset`. The time bounds are offset-bearing ISO instants, inclusive from and exclusive to; six fractional digits are preserved. Reason and old/new searches are case-sensitive substring filters. The latter search only top-level string values in `status`, `name` and `display_name`; nested and other fields are excluded from search. Results are ordered by database event time descending and ID descending; offset pages can move when concurrent new events arrive.

The response contains the event ID, actor ID and name snapshot, UTC event time with microseconds, location/visit/support-session references where present, subject type/ID, action, reason, old/new data and request ID. Sensitive credential fields are removed from the response; the ordinary staff timeline remains a separate permission-filtered projection. No mutation operation is exposed. A missing accessible event is `404`, invalid filters are `400`, and missing authentication or insufficient permissions are `401` or `403`.

Platform authentication uses separate `/api/v1/platform/auth` challenge, verify, refresh, me and sign-out operations. Access and refresh credentials are separate; only access credentials are bearer credentials. Credential endpoints may return 429 for rate limiting or 503 when the limiter is unavailable. See [platform authentication](PLATFORM-AUTH.md) and OpenAPI for the wire contract.

## Platform tenant directory and provisioning

The `/api/v1/platform/tenants` routes require a valid platform access bearer token. Responses use `Cache-Control: no-store`. The platform directory returns only tenant `id`, `name`, `status` and `defaultLocale`; tenant business records and staff credentials are outside the directory.

| Method and relative path | Operation |
| --- | --- |
| `GET /` | List tenants by ascending ID using the common `limit` and `offset` bounds. |
| `GET /{id}` | Read tenant directory detail by decimal-string ID. |
| `POST /` | Create an active tenant from `name`, `defaultLocale` (`tr`, `en`, `es`), `locationName`, `adminLogin` and `adminName`. |

Creation returns `{ tenant, temporaryPassword }` after the initial location, user, membership, protected Admin assignment, default roles and grants commit atomically. The server derives the actor and audit metadata from the verified platform session. The temporary password is generated server-side, valid for 24 hours and must be changed before staff context selection. The plaintext appears only in the successful creation response; clients discard it after handoff and when leaving the provisioning context. Duplicate or unavailable global login returns a generic `409` without partial tenant creation. Invalid input returns `400`, invalid platform sessions `401` and an absent directory record `404`. Support access remains separate.

## Platform support sessions

The `/api/v1/platform/support-sessions` operations use a platform access bearer token, separate from staff authorization. Responses use `Cache-Control: no-store`.

| Method and relative path | Operation |
| --- | --- |
| `GET /` | List the administrator's sessions, including ended and expired records, by ascending ID with optional `tenantId`, `limit` and `offset`. |
| `POST /` | Open a support session from `tenantId`, a nonblank `reason` of at most 1,000 characters without control characters and integer `durationMinutes` from 1 to 60. |
| `POST /{id}/end` | End an active session belonging to the authenticated administrator. |
| `GET /{id}/summary` | Read the session's tenant summary (`id`, `name`, `status`, `defaultLocale`) with a committed support-read audit event. |

Open and end return a session record; list wraps these records in `items`. Each record contains decimal-string `id`, `tenantId`, `reason`, UTC `createdAt`, `expiresAt` and nullable `endedAt`. The server derives the actor, tenant scope, lifecycle times and audit metadata. Expiry is checked against the post-lock database clock. Invalid input returns `400`; invalid lifecycle authentication returns `401`; an unavailable end target returns `404`; unavailable tenant creation or a session that is already ended or expired returns `409`. The summary deliberately reports a generic `503` for denial or an unavailable audited read, including transaction or audit failure, without returning summary data. Clients must not automatically replay an audited read after an uncertain outcome. No support route changes tenant business records. The tenant's Admin can inspect committed support events in the existing tenant audit stream.

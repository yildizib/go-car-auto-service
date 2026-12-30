# Screen flows

Status: V1 planning baseline. These are screen and state contracts, not implemented screens. Every action is authorized again on the server. Mobile layouts use steps; desktop layouts may show adjacent panels without changing the flow. The server creates automatic event timestamps in UTC; clients send no event time for ordinary actions. APIs return UTC instants, which apps display in the device's local time. Appointment entry follows the same rule: the app converts the chosen device-local date and time to a UTC instant and sends only that instant.

## F1. Sign in and active location

The Tenant Admin creates staff with a temporary password. First login forces a password change. A user with several tenant memberships chooses one; a user assigned to several locations chooses an active location. The active location stays visible in the app header.

```mermaid
flowchart LR
  A["Sign in"] --> B{"Temporary password?"}
  B -->|Yes| C["Change password"]
  B -->|No| D["Choose tenant if needed"]
  C --> D
  D --> E["Choose active location if needed"]
  E --> F["Home: summary cards, appointments, open visits (GET /home/summary)"]
```

## F2. Appointment

The list has location and date filters. Its date defaults to "today" on the device; the app converts that local day to a half-open UTC range and requests it. A new appointment needs contact name, phone, date and time, and reason; plate is optional. The form shows the device's time zone next to the time field. The app sends the chosen instant as UTC; the server stores it as is and the API returns it as UTC. Appointment screens display it in the device's local time. Customer and vehicle master records may be linked now or resolved at arrival. Editing and cancellation create server-timed history and audit events.

```mermaid
flowchart LR
  A["Appointment list: service-location day"] --> B["New appointment"]
  B --> C["Contact, device-local time, reason, optional plate"]
  C --> D["Convert chosen time to a UTC instant"]
  D --> H["Server stores the UTC instant"]
  H --> E{"Next action"}
  E -->|Edit or cancel| F["Update with history"]
  E -->|Vehicle arrived| G["Start intake"]
```

## F3. Find or create customer and vehicle

Search covers the current tenant across locations. Show possible duplicate customers/vehicles, but do not auto-merge them. A customer is an individual or organization. An organization requires a primary contact. A vehicle has one current primary customer, with earlier associations retained.

```mermaid
flowchart LR
  A["Search customer or vehicle"] --> B{"Match found?"}
  B -->|Yes| C["Select existing records"]
  B -->|No| D["Create person or organization"]
  D --> E["Create vehicle and link customer"]
  C --> F["Confirm match"]
  E --> F
```

## F4. Plate, VIN, and odometer capture

In the PWA, staff can capture a photo with the device camera or pick an image file. If server-side OCR is enabled, it returns a candidate only; always show it for confirmation or correction before saving. When OCR is unavailable or fails, fall back to manual entry. Keep the source image with the intake record. VIN may be absent with a warning; foreign plates are free text.

Scan, then attach (slice 4a). The scan is stateless: the browser downscales the photo to at most 1600 px JPEG and posts it with the field name to `POST /api/v1/intake/scan` (`visit.create` and an active location; 30 per minute per IP; JPEG, PNG or WebP only). The answer is `{available, candidate, confidence}`; any OCR-side failure is a `200` with `available: false`, so the typed field always keeps working. The server stores neither the image nor the value; it writes an `ocr.scan` audit row with the field, availability, whether a value was found and the confidence. The wizard holds the original photo in browser memory. Plate and VIN scanning is offered only in the new-vehicle form (an existing vehicle already has its plate); the odometer scan is always offered in the handover step. Nothing is filled until the user presses Use; Edit copies the candidate into the field for correction. A confidence below 0.6 is labelled uncertain. Only a user with `visit.create` sees the camera button.

After the visit is created, the wizard uploads each held photo as an intake photo (only when the user has `media.add`) and then posts `POST /api/v1/visits/:id/intake-captures` with `{field, decision, ocrCandidate, confirmedValue, mediaLinkId}` per scanned field. The server compares each value with what the visit and vehicle saved, re-derives the decision (`manual`, `confirmed`, `corrected`) from the normalized candidate and value, and refuses a mismatch with `422 capture_mismatch`. A second post for a visit is `409 capture_exists`, which the client treats as done. If the upload or the post fails, the visit stays open and the wizard offers Retry (already uploaded photos are not sent again) or Skip and go to the visit.

```mermaid
flowchart LR
  A["Plate, VIN, or odometer field"] --> B{"Input method"}
  B -->|Camera / file upload| C["Upload image; run optional server OCR"]
  B -->|Manual| F["Type value"]
  C --> D{"Candidate found?"}
  D -->|Yes| E["Confirm or correct candidate"]
  D -->|No| F
  E --> G["Apply confirmed value in the form"]
  F --> G
  G --> H["Visit created: upload photos, record captures"]
```

## F5. Intake and visit creation

Appointment details carry forward without duplicate entry; walk-ins start from an empty intake. Require the drop-off person's full name and phone. National ID/email are optional. Resolve customer/vehicle, capture the complaint and current odometer or a reason it is unavailable, and review before opening one visit at the active location. The receiving staff member and UTC time are recorded from the authenticated request and server application clock; the client sends no event time.

```mermaid
flowchart LR
  A["Appointment arrival or walk-in"] --> B["Resolve customer and vehicle"]
  B --> C["Confirm identifiers, odometer, complaint"]
  C --> D["Drop-off person and intake images"]
  D --> E["Review intake"]
  E --> F["Open visit at fixed location"]
  F --> G["Attach scanned photos and capture records"]
```

## F6. Visit list and detail

There is a filtered list, not a separate work board. Show open, closed, and canceled visits, with location and date filters. Detail shows operations, photos, and timeline. Cross-location records within the tenant are readable; ordinary edits require assignment to that visit's location.

```mermaid
flowchart LR
  A["Filtered visit list"] --> B["Visit detail"]
  B --> C["Operations"]
  B --> D["Photos"]
  B --> E["Timeline"]
  C --> F["Add maintenance or free operation"]
```

## F7. Maintenance operation

Mileage may suggest templates (the published template with the nearest threshold at or below the odometer reading is marked suggested; the others stay available), but the worker confirms one. Writes need an open visit (`409 visit_not_open`), the actor's active location to be the visit's location (`403 wrong_location`), and the current `version` (`409 version_conflict`). Copy the published revision into the operation. Each item is pending, done, or not applicable; not applicable requires an item reason. Record the actor/time of each item change. Notes, images, and replaced parts belong to the maintenance operation as a whole.

```mermaid
flowchart LR
  A["Add maintenance"] --> B["Choose suggested or other template"]
  B --> C["Copy published checklist revision"]
  C --> D["Mark items and not-applicable reasons"]
  D --> E["General notes, images, parts"]
  E --> F["Save and show actors"]
```

## F7a. Visit and operation photos

On the Parts & Photos tab staff attach a photo to the intake (general) or to a live operation: choose the target, pick or capture an image (`<input type="file" accept="image/*" capture="environment">`) and add it. The browser sends it as multipart to `POST /visits/:id/media`. The server locks the visit, then checks in this order: the visit exists (`404`), the actor's location (`403 wrong_location`), the visit is open (`409 visit_not_open`), the operation is live and belongs to the visit (`422 operation_invalid`), the size (`413 file_too_large`, 10 MB), a file is present (`422 file_required`), the real image type from the file's magic bytes (`415 unsupported_media_type`: JPEG, PNG, WebP and HEIC), and fewer than 50 live photos (`409 media_limit_reached`). The bytes are written to the storage port first, then the asset, the visit link and the `media.added` event are committed together; if that fails the bytes are removed. Thumbnails are fetched through the authenticated `GET /media/:linkId/content` route (reading needs `history.read`). A photo is never edited or deleted: `media.void_open` lets staff void a live photo with a mandatory reason while the visit is open (`media.voided`; a second void is `409 media_voided`). Closed and canceled visits show their photos read-only.

## F8. Free operation

A short title and a note are required in slice 3b; images join in slice 3c. Replaced parts are optional. The operation has no automatic owner; each contribution retains its own actor and timestamp.

```mermaid
flowchart LR
  A["Add free operation"] --> B["Short title"]
  B --> C["Note or image"]
  C --> D["Optional replaced parts"]
  D --> E["Review and save"]
  E --> F["Actor and time in timeline"]
```

## F9. Add or void image and part

Preview an image before linking it to intake or an operation. A part needs name and quantity; code is optional. There is no stock, price, or invoice effect. On an open visit, voiding preserves the original record and adds history.

```mermaid
flowchart LR
  A["Visit or operation"] --> B{"Add"}
  B -->|Image| C["Choose and preview"]
  B -->|Part| D["Name, quantity, optional code"]
  C --> E["Link and save"]
  D --> E
  E --> F["Actor and time recorded"]
```

## F10. Pickup, closure, and cancellation

The default Chief and Tenant Admin roles can close/cancel. Closure needs a result summary, reasons for pending checklist items, and the pickup person's name. The delivering staff member and UTC instant come from the authenticated server operation and server application clock; the client sends no event time. The client shows the returned UTC instant in the device's local time. Cancellation needs a reason and has no pickup event. A closed visit is read-only.

Implementation (slice 3c): `POST /visits/:id/close` (`visit.close`) and `POST /visits/:id/cancel` (`visit.cancel`) take the visit `version`. The server locks the visit row, then answers `404`, `403 wrong_location`, `409 visit_not_open` and `409 version_conflict` in that order. A close with pending checklist items of non-voided operations and no `pendingItemsReason` returns `400 pending_reason_required`; without pending items the reason is not stored. One transaction sets the status, writes the pickup handover (name only) and a `visit.closed` / `visit.canceled` timeline event. Closed and canceled visits are immutable in the database.

```mermaid
flowchart LR
  A["Open visit"] --> B{"Close or cancel"}
  B -->|Close| C["Result and pending-item reasons"]
  C --> D["Pickup person"]
  D --> E["Confirm handover and lock visit"]
  B -->|Cancel| F["Save cancellation reason"]
```

## F11. Customer, vehicle, and service history

Search the whole tenant. A vehicle card shows its current customer and prior associations. Visits show their immutable service locations, operations, and timeline. Delivered vehicle master changes require a reasoned Tenant Admin amendment.

```mermaid
flowchart LR
  A["Find customer or vehicle"] --> B["Customer card"]
  B --> C["Vehicle and association history"]
  C --> D["Visits with location labels"]
  D --> E["Operations and timeline"]
```

### Front desk behavior and status codes (F2, F3, F5, F6, F11)

All routes are under `/api/v1`. Reads span every location of the tenant; writes on appointments and visits need the session's active location to equal the record's location, otherwise `403 wrong_location`. A record of another tenant is invisible and returns `404`, never `403` (this includes IDs sent in a request body). A stale `version` returns `409 version_conflict`.

- **Customers** (`customer.read|create|update`). Search is accent- and case-folded (Turkish `İ/ı` included). Create returns `201` with `duplicates` hints and never merges. An organization needs a primary contact (`400`; removing it later: `409 primary_contact_required`).
- **Vehicles** (`vehicle.read|create|update_open`). The plate is normalised for matching (`34 abc 123`, `34-ABC-123` and `34ABC123` are one plate). A VIN already used in the tenant returns `409 vin_taken`. Changing the customer (`PUT /vehicles/:id/customer`) closes the old association and keeps it as history. Plate and VIN of a vehicle with a delivered visit are locked (`409 vehicle_locked`); deactivating a vehicle or customer with an open visit returns `409 has_open_visit`.
- **Appointments** (`appointment.read|create|update|cancel`). `scheduledAt` is a UTC instant (ISO with `Z`) stored and returned unchanged. The list takes `locationId`, `from` (inclusive) and `to` (exclusive), at most 31 days (`400` otherwise). Only a `scheduled` appointment can be edited or cancelled (`409 appointment_not_scheduled`); cancelling needs a reason.
- **Visits** (`visit.read|create`). `POST /visits` needs a drop-off name and phone and exactly one of `odometerKm` and `odometerUnavailableReason` (`400` otherwise). The customer must be the vehicle's current primary customer (`409 customer_not_current`); inactive customers or vehicles return `409 customer_inactive` / `409 vehicle_inactive`. Converting an appointment is atomic: of two parallel requests one gets `201`, the other `409 appointment_already_converted`. The drop-off national ID is stored but every response returns it masked (last three characters).
- **History** (`history.read`). `GET /customers/:id/history` and `GET /vehicles/:id/history` return visits, appointments and a newest-first timeline with actor names; the vehicle view adds the owner associations.
- **Atomicity.** Business writes, audit rows and history rows share one transaction; a failure leaves none of them behind.

## F12. Amend a closed visit or delivered vehicle

Authorization is by permission key only: `vehicle.amend_delivered` (a vehicle with at least one closed visit) and `visit.amend_closed` (a closed visit; the actor's active location must equal the visit's location). The protected Tenant Admin role holds both by default; a Tenant Admin can grant them to Chief or any other role, and the screens follow after the next session refresh (a page reload) without a new sign-in. No role name is checked anywhere.

The person sees old and new values and supplies a mandatory reason. Keep the old historical value. Write the amendment, human-readable timeline event, and technical audit event atomically.

- **Routes.** `POST /vehicles/:id/amendments` (`plate`, `vin`, `make`, `model`, `year`) and `POST /visits/:id/amendments` (`resultSummary`, `odometerKm` / `odometerUnavailableReason`, `pendingItemsReason`). Each body carries the record `version`, the changed fields only, and a non-blank `reason`. The response is the updated record.
- **Errors.** `409 version_conflict`, `409 no_change` (nothing differs), `409 visit_not_closed`, `409 vehicle_not_delivered`, `409 vin_taken`, `409 wrong_location`, `400` for a blank reason, `403` without the permission, `404` across tenants.
- **Records.** One `record_amendment` row (before and after of the changed fields, reason, actor), a `visit.amended` or `vehicle.amended` timeline event, and the generic audit rows of the update, all in the request transaction.
- **Staff screen.** A closed visit shows "Ziyareti düzelt" and "Aracı düzelt" only to holders of the matching key; the form lists the old to new changes before the reason and the submit button stays disabled until something changed and a reason is given.

```mermaid
flowchart LR
  A["Locked visit or vehicle"] --> B["Admin amendment"]
  B --> C["Old value, new value, reason"]
  C --> D["Confirm"]
  D --> E["Amendment, timeline, audit"]
```

## F13. Manage maintenance templates

Tenant Admin (permission `template.manage`) edits Turkish, English, and Spanish labels and a mileage suggestion threshold in the Team page's Templates tab. A template starts as draft revision 1; saving a draft is allowed any number of times, and publishing (after a confirmation) freezes the revision for good. A change to a published template starts a new draft copied from the latest published revision (`201`); only one draft exists at a time (`409 draft_exists`). Discarding a draft deletes it, and the template too when it had no published revision. Publishing needs all three titles and at least one item with all three labels (`409 revision_incomplete`); a published revision cannot be edited (`409 revision_not_draft`). Archived templates cannot gain drafts (`409 template_archived`); archive and restore are idempotent. A stale `version` returns `409 version_conflict`; a code already used in the tenant returns `409 template_code_taken`; the code never changes after creation. Existing operation copies remain unchanged. Reading the published list (`GET /templates/published`) is allowed to `template.manage` or `visit.read`, so technicians can pick a template later; everything else needs `template.manage`. Each publish is recorded on the timeline as `template.revision.published`.

```mermaid
flowchart LR
  A["Template list"] --> B["Create template or revision"]
  B --> C["Three-language labels and items"]
  C --> D["Mileage suggestion threshold"]
  D --> E["Publish revision"]
  E --> F["Available to new operations"]
```

## F14. Manage tenant users, roles, and locations

Each tenant retains at least one active protected Tenant Admin. That admin can manage only their tenant's users, role-permission mapping, locations, templates, and settings. Location deletion is replaced by deactivation. Permission keys are fixed by the product; tenant roles are configurable.

```mermaid
flowchart LR
  A["Tenant administration"] --> B{"Area"}
  B -->|User| C["Temporary password, roles, locations"]
  B -->|Role| D["Choose from permission catalog"]
  B -->|Location| E["Create, edit, deactivate"]
  C --> F["Save and audit"]
  D --> F
  E --> F
```

### F14 behavior and status codes

All routes are under `/api/v1/tenant` and need `user.manage`, `role.manage` or `location.manage` respectively. Every change checks the record's `version`; a stale one returns `409 version_conflict`. A record that belongs to another tenant is invisible and returns `404`, never `403`.

- **Create user.** The response carries a 16-character temporary password exactly once; the list never returns it. Hand it to the person out of band. It expires after 72 hours and must be changed at first sign-in. If the login name already exists in another tenant, the user is attached to this tenant without a new password (`temporaryPassword` is `null`). A login name that is already a member of this tenant returns `409 login_taken`.
- **Reset password.** Issues a new temporary password and revokes the user's sessions. A login this tenant only attached (it was created by another tenant) cannot be reset by it: `409 shared_login`.
- **Roles.** Permission keys come from the fixed catalog; an unknown key is `400`. The protected admin role cannot change permissions or status (`409 protected_role`). A role edit takes effect on the member's next request.
- **Locations.** The time zone must be a valid IANA zone (`400` otherwise). Deactivating a location removes it from selection and makes location-scoped writes with that location return `409 location_inactive`.
- **Last admin.** Removing the protected role from, or deactivating, the last active holder returns `409 last_admin`. The check locks the tenant's protected role row, so two concurrent removals leave exactly one admin.
- **Staff screen.** `/team` in the staff PWA has Users, Roles and Locations tabs; a tab shows only when the session holds its permission, and the shell link appears when any of the three is held. A temporary password is shown once in a dialog and dropped from memory when it closes. The protected admin role is read-only. A user form lists roles and locations only when the actor also holds `role.manage` / `location.manage`, because those lists need them.

## F15. View audit

Anyone holding `audit.read` (the protected Tenant Admin role by default; grantable to any role) filters their own tenant's audit by time, actor, location, record, or action. The detail shows old/new values, reason, and request ID where relevant. Event times are returned in UTC and shown in the device's local time. Ordinary business reads are not audited; platform support reads are.

Logging binds everyone: every actor and every outcome is recorded, and no role bypasses it. Besides the row-change triggers, the application records `audit.view` (a read of the audit itself), `access.denied` (a permission or location denial), `auth.login.*`, `auth.logout`, `auth.tenant.selected`, `auth.location.selected`, `auth.refresh.rejected`, `platform.refresh.rejected` and `platform.logout`. A refresh that succeeds is not audited (it only rotates the token); a rejected one is. A test (`audit-coverage`) fails when a mutating route or tenant table is neither audited nor on an explicit allow-list.

- **Routes.** `GET /audit` (filters `from`, `to` as UTC instants, `action` with an optional trailing `*`, `subjectType`, `subjectId`, `actorId`, `locationId`, `limit`, keyset `cursor`; `400 bad_cursor`) and `GET /audit/:id` (`404` across tenants). `national_id` is stripped from before/after JSON by the trigger.
- **Staff screen.** `/audit` shows a filter bar (local day range converted to UTC, action, record), the list with "load more", and a detail with actor, subject, before/after, reason and request ID. "This actor's events" in the detail sets the actor filter. On a phone the list and detail are separate views with a back button. The navigation item and the page appear only with `audit.read`.

```mermaid
flowchart LR
  A["Audit list"] --> B["Filter"]
  B --> C["Event detail"]
  C --> D["Actor, time, before/after, request ID"]
```

## F16. Platform administration

The separate platform admin PWA (served under `/admin/` on the same domain, with its own manifest, build, service-worker scope, and auth path) requires strong MFA. Platform Admin creates tenants and their first Tenant Admin. A support session requires tenant, reason, and expiry; it is read-only and every support read is audited. Platform identity is never a tenant role.

The first platform admin is created from the server with the CLI (`node dist/cli/create-platform-admin.js --login <name>`, password on stdin); it prints the TOTP enrolment URI once. Sign-in has two steps: `POST /platform/auth/login` (password) returns only a five-minute challenge token, and `POST /platform/auth/totp` (six-digit code, a step never reused) returns the access token and the `ge_prt` refresh cookie. Both steps are rate limited, every failure is a generic `401 invalid_credentials`, and `platform.login.succeeded`, `platform.login.failed` and `platform.mfa.failed` are audited with no tenant. Staff tokens are never accepted on `/platform/*`, and platform tokens are never accepted on staff routes.

Tenant provisioning is `POST /platform/tenants` (list: `GET /platform/tenants`). One transaction creates the tenant, its first location, the four default roles with their permissions, and the first Tenant Admin (protected role, assigned to that location) with a generated temporary password valid for 72 hours that must be changed at first sign-in. The temporary password is returned once in the response and is never written to the audit log. A login name that already exists is rejected with `409 login_taken`; provisioning never attaches an existing login, and any failure rolls the whole transaction back. `platform.tenant.provisioned` is audited against the new tenant. The list shows, per tenant, active locations and active users (active membership of an active login), newest first.

```mermaid
flowchart LR
  A["Separate platform admin PWA"] --> B["MFA sign-in"]
  B --> C{"Action"}
  C -->|Provision| D["Tenant and initial Tenant Admin"]
  C -->|Support| E["Tenant, reason, expiry"]
  E --> F["Read-only support session"]
  F --> G["Audit every read"]
```

**Support sessions (slice 4b-1).** A platform admin opens a session with `POST /platform/support/sessions` (`tenantId`, a reason of 10 to 500 characters, `durationMinutes` 5 to 240, default 60). A session is active while `ended_at` is null and `expires_at` is in the future (judged by the database clock); `ended` wins over `expired`. One admin may hold at most three active sessions (a fourth returns `409 too_many_sessions`; an advisory lock serialises concurrent starts). `GET /platform/support/sessions` lists the admin's own sessions and `POST /platform/support/sessions/:id/end` ends one idempotently (another admin's id is `404`). The session is read-only: the only routes under `/platform/support/sessions/:sessionId/` are seven GETs (`tenant`, `locations`, `users`, `visits`, `visits/:id`, `audit`, `audit/:id`); there is no media route and no write route.

```mermaid
sequenceDiagram
  participant A as Platform admin
  participant S as Support read
  participant D as Database
  A->>S: GET /platform/support/sessions/:id/visits
  S->>D: begin (platform role)
  S->>D: load session, check active (DB clock)
  alt inactive, foreign or unknown
    S->>D: write support.read.denied, commit
    S-->>A: 403 support_session_inactive (same body for every cause)
  else active
    S->>D: write support.read (resource, session id)
    S->>D: set transaction read only, set tenant context
    S->>D: run the existing tenant read with an empty-permission actor
    S-->>A: 200 data
  end
```

Every successful read writes a `support.read` audit row before the data is read; if that audit write fails the read fails and no data is returned. A read that then fails inside the callback (for example a visit of another tenant, `404`) rolls its `support.read` row back with the transaction; a denial persists its own `support.read.denied` row. Session start and end write `support.session.started` and `support.session.ended`. All of these carry `support_session_id` and appear in the tenant's own audit view, so a tenant can see when the platform looked at its data. Reading the audit through a support session does not write an `audit.view` row.

**Admin PWA screens.** `/admin/login` runs the two steps in one card: password, then the 6-digit code. The challenge token is held in component state only. `/admin/tenants` lists tenants with their location and active-user counts. `/admin/support` starts a session (tenant, reason of at least 10 characters, duration) and lists the admin's sessions with an active, ended or expired badge; `/admin/support/:id` shows a banner with the tenant, the reason, a live countdown and an End button, plus read-only tabs (overview, locations, users, visits, audit) that contain no form controls. At expiry the countdown stops the tabs and no further read is issued; a `403 support_session_inactive` shows a translated message. `/admin/provision` posts the tenant form; the temporary password appears once in a handoff card and is discarded when the view is left or closed. A taken admin login (`409 login_taken`) is shown on the admin login field.

## F17. Backup alerts and system health

`ge-backup` and `ge-offsite` record each run in `<BACKUP_PATH>/.status.json` (times, sizes, a path-free last error, free and total bytes of the backup, media and data disks). The hourly `ge-watch` job reads it and keeps exactly one alert state in `<BACKUP_PATH>/.alert-state`: `ok`, `dump_failed`, `dump_stale` (no good dump for `ALERT_STALE_HOURS`, 30), `offsite_failed`, `offsite_stale` (6 hours more), or `disk_low` (free space under 10% or `ALERT_DISK_MIN_BYTES`, whichever is larger). A webhook (`ALERT_WEBHOOK_URL`, payload `{"text","state","since","host"}`) is sent on a state change, as a reminder every 24 hours while the state stays bad, and once as "recovered"; a failed delivery is retried the next hour. An unreadable status file leaves the state unchanged. With no URL the state is still recorded.

The api reads both files through a read-only mount (`STATUS_DIR`, default `/backup`) and serves them to platform admins at `GET /api/v1/platform/system-health` (a staff token gets the same refusal as every `/platform` route). A missing or unreadable file reads as `unknown`, a status file older than 36 hours as `stale`; ages never go below 0 and a disk with no total shows no bar. The admin **System** page shows the state badge, the last dump and off-site times and three disk meters.

```mermaid
flowchart LR
  A["ge-backup / ge-offsite"] --> B[".status.json"]
  B --> C["ge-watch (hourly)"]
  C --> D[".alert-state"]
  C -->|change, 24 h reminder, recovery| E["Webhook"]
  B --> F["api: GET /platform/system-health"]
  D --> F
  F --> G["Admin System page"]
```

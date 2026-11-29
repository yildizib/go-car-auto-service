# Screen flows

Status: V1 screen and state contracts. Staff sign-in/password change and separate platform MFA screens are implemented; the remaining flows are incomplete. Consult [TASKS.md](TASKS.md) for delivery evidence rather than treating these contracts as completed screens. Every action must be authorized again on the server. Mobile layouts use steps; desktop layouts may show adjacent panels without changing the flow. The server creates automatic record and audit timestamps in UTC; clients send no event time for ordinary actions. For appointments, clients send the selected date/time with an explicit UTC offset; server code converts it to UTC. APIs return UTC instants, which apps display in the device's local time. A single append-only `AUDIT_EVENT` stream supplies the planned user-facing timeline; eligible deleted records will appear in a permission-protected trash view.

## F1. Sign in and active location

The Tenant Admin creates staff with a temporary password. First login forces a password change before tenant selection. Sign-in verifies the global user identity and records a globally scoped security event with the verified actor; an unknown identity failure uses the system actor. No tenant is guessed from a login name. A user with several tenant memberships then chooses one; a user assigned to several locations chooses an active location. Tenant-scoped actions require membership and location authorization again on the server. The active location stays visible in the app header.

```mermaid
flowchart LR
  A["Sign in"] --> B{"Temporary password?"}
  B -->|Yes| C["Change password"]
  B -->|No| D["Choose tenant if needed"]
  C --> D
  D --> E["Choose active location if needed"]
  E --> F["Home: appointments, open visits, search"]
```

## F2. Appointment

The list has location and date filters. A new appointment needs contact name, phone, selected date/time, and reason; plate is optional. The app shows the selected time locally and sends it as an ISO 8601 timestamp with an explicit UTC offset. Server code validates the timestamp, converts it to UTC, and stores only `scheduled_at`. The API later returns that UTC instant; the app displays it in the device's local time. The appointment time is separate from server-generated creation and update timestamps. Customer and vehicle master records may be linked now or resolved at arrival. Editing and cancellation create server-timed audit events; deletion of an unconverted erroneous appointment is a separate, reversible action.

```mermaid
flowchart LR
  A["Appointment list: location and date filters"] --> B["New appointment"]
  B --> C["Contact, chosen time, reason, optional plate"]
  C --> D["Send ISO 8601 time with UTC offset"]
  D --> H["Server converts and stores scheduled_at in UTC"]
  H --> I["Later read: API UTC, app local display"]
  I --> E{"Next action"}
  E -->|Edit or cancel| F["Update with audit event"]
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

On Android/iOS, camera OCR produces a candidate only. Show it for confirmation or correction before saving. On failure, use manual entry. Desktop uses manual entry and optional image attachment. Keep the source image with the intake record. VIN may be absent with a warning; foreign plates are free text.

```mermaid
flowchart LR
  A["Plate, VIN, or odometer field"] --> B{"Input method"}
  B -->|Mobile camera| C["Capture image and run OCR"]
  B -->|Manual or desktop| F["Type value"]
  C --> D{"Candidate found?"}
  D -->|Yes| E["Confirm or correct candidate"]
  D -->|No| F
  E --> G["Apply confirmed value and link image"]
  F --> G
```

## F5. Intake and visit creation

Appointment details carry forward without duplicate entry when the active location matches the appointment location; walk-ins start from an empty intake. An arrival at another location uses direct intake and the appointment is managed separately. Require the drop-off person's full name and phone. National ID/email are optional. Resolve customer/vehicle, capture the complaint and current odometer or a reason it is unavailable, and review before opening one visit at the active location. The receiving staff member and UTC time are recorded from the authenticated request and server application clock; the client sends no event time.

Staff with visit read and media add permissions can preview/remove optional intake images before confirming. After the server confirms the new visit, upload each selected image independently. Display attachment progress and allow explicit same-key retry of an unsuccessful attachment without resubmitting the visit.

```mermaid
flowchart LR
  A["Appointment arrival or walk-in"] --> B["Resolve customer and vehicle"]
  B --> C["Confirm identifiers, odometer, complaint"]
  C --> D["Drop-off person and intake images"]
  D --> E["Review intake"]
  E --> F["Open visit at fixed location"]
  F --> K{"Images selected?"}
  K -->|No| I["View visit"]
  K -->|Yes| G["Upload selected images to confirmed visit"]
  G --> H{"Attachment confirmed?"}
  H -->|Yes| I
  H -->|No| J["Retry attachment explicitly"]
  J --> G
  H -->|Leave visit intact| I
```

## F6. Visit list and detail

There is a filtered list, not a separate work board. Show open, closed, and canceled visits, with location and date filters. Detail shows operations, photos, and a localized timeline projected from audit events. Cross-location records within the tenant are readable; ordinary edits require assignment to that visit's location. Visits are canceled or closed, never moved to the trash.

```mermaid
flowchart LR
  A["Filtered visit list"] --> B["Visit detail"]
  B --> C["Operations"]
  B --> D["Photos"]
  B --> E["Timeline"]
  C --> F["Add maintenance or free operation"]
```

## F7. Maintenance operation

Mileage may suggest templates, but the worker confirms one. Copy the published revision into the operation. Each item is pending, done, or not applicable; not applicable requires an item reason. Record the actor/time of each item change. Notes, images, and replaced parts belong to the maintenance operation as a whole.

```mermaid
flowchart LR
  A["Add maintenance"] --> B["Choose suggested or other template"]
  B --> C["Copy published checklist revision"]
  C --> D["Mark items and not-applicable reasons"]
  D --> E["General notes, images, parts"]
  E --> F["Save and show actors"]
```

## F8. Free operation

A short title and at least one note or image are required. Replaced parts are optional. The operation has no automatic owner; each contribution retains its own actor and timestamp.

```mermaid
flowchart LR
  A["Add free operation"] --> B["Short title"]
  B --> C["Note or image"]
  C --> D["Optional replaced parts"]
  D --> E["Review and save"]
  E --> F["Actor and time in timeline"]
```

## F9. Add or void image and part

Preview an image before linking it to intake or an operation. A part needs name and quantity; code is optional. There is no stock, price, or invoice effect. On an open visit, removing an operation, part, or media link sets its deletion metadata and writes an audit event; it does not erase the row. An authorized user may restore it from the trash while the visit is still open.

```mermaid
flowchart LR
  A["Open visit or operation"] --> B{"Action"}
  B -->|Image| C["Choose and preview"]
  B -->|Part| D["Name, quantity, optional code"]
  B -->|Remove| G["Set deleted_at and deleted_by"]
  C --> E["Link and save"]
  D --> E
  E --> F["Audit actor and time"]
  G --> F
```

## F10. Pickup, closure, and cancellation

The default Chief and Tenant Admin roles can close/cancel. Closure needs a result summary, reasons for pending checklist items, and the pickup person's name. The delivering staff member and UTC instant come from the authenticated server operation and server application clock; the client sends no event time. The client shows the returned UTC instant in the device's local time. Cancellation needs a reason and has no pickup event. A closed visit is read-only.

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

## F12. Amend a closed visit or delivered vehicle

The Tenant Admin sees old and new values and supplies a mandatory reason. The record update and one or more immutable audit rows with old/new values, reason, actor, and request ID commit atomically. The timeline is rendered from those audit rows; there is no separate amendment or history table.

```mermaid
flowchart LR
  A["Locked visit or vehicle"] --> B["Admin amendment"]
  B --> C["Old value, new value, reason"]
  C --> D["Confirm"]
  D --> E["Update and audit event; timeline reads audit"]
```

## F13. Manage maintenance templates

Tenant Admin edits Turkish, English, and Spanish labels and a mileage suggestion threshold. Each revision has `draft` or `published` status. Publishing changes the status and writes an audit event; the published revision then freezes. The publication time comes from that event rather than a `published_at` column. Existing operation copies remain unchanged; a change creates a new revision.

```mermaid
flowchart LR
  A["Template list"] --> B["Create template or revision"]
  B --> C["Three-language labels and items"]
  C --> D["Mileage suggestion threshold"]
  D --> E["Publish revision"]
  E --> F["Available to new operations"]
```

## F14. Manage tenant users, roles, and locations

Each tenant retains at least one active protected Tenant Admin. That admin can manage only their tenant's users, role-permission mapping, locations, templates, settings, and eligible-record trash. Location deletion is replaced by deactivation; users and the protected role are never trash items. Permission keys are fixed by the product; tenant roles are configurable.

```mermaid
flowchart LR
  A["Tenant administration"] --> B{"Area"}
  B -->|User| C["Temporary password, roles, locations"]
  B -->|Role| D["Choose from permission catalog"]
  B -->|Location| E["Create, edit, deactivate"]
  B -->|Trash| G["Inspect and restore eligible records"]
  C --> F["Save and audit"]
  D --> F
  E --> F
  G --> F
```

## F15. View audit

Tenant Admin filters their own tenant's single immutable audit stream by time, actor, location, record, or action. The detail shows old/new values, reason, and request ID where relevant. A separate staff-facing timeline filters and localizes these same events without exposing raw sensitive audit data. Event times are returned in UTC and shown in the device's local time. Ordinary business reads are not audited; platform support reads are.

```mermaid
flowchart LR
  A["Audit list"] --> B["Filter"]
  B --> C["Event detail"]
  C --> D["Actor, time, before/after, request ID"]
```

## F16. Platform administration

The separate desktop package signs in with a password and a time-limited, single-use TOTP challenge; failures and revocation return to sign-in. TOTP is not phishing-resistant. Platform Admin creates tenants and their first Tenant Admin. A support session requires tenant, reason, and expiry; it is read-only and every support read is audited. Platform identity is never a tenant role.

```mermaid
flowchart LR
  A["Separate platform desktop package"] --> B["MFA sign-in"]
  B --> C{"Action"}
  C -->|Provision| D["Tenant and initial Tenant Admin"]
  C -->|Support| E["Tenant, reason, expiry"]
  E --> F["Read-only support session"]
  F --> G["Audit every read"]
```

## F17. Trash and restore

Tenant Admin sees soft-deleted, eligible records within their tenant, with entity type, location where applicable, deletion actor, and UTC deletion time displayed locally. They may inspect a record and restore it if active-record uniqueness, location permissions, and current business constraints still hold. A conflict leaves the row in the trash with an explanation. Restoration clears `deleted_at`/`deleted_by`, updates `updated_at`/`updated_by`, and writes an immutable audit event. Revoked permission assignments, protected users/roles, locations, closed visits, handovers, published revisions, identity sessions, and audit events never appear here.

```mermaid
flowchart LR
  A["Tenant trash"] --> B["Filter and inspect deleted record"]
  B --> C["Request restore"]
  C --> D{"Current constraints pass?"}
  D -->|Yes| E["Clear deletion fields, update last editor, audit restore"]
  D -->|No| F["Show conflict; keep record in trash"]
```

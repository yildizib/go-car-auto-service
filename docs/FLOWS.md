# Screen flows

Status: V1 planning baseline. These are screen and state contracts, not implemented screens. Every action is authorized again on the server. Mobile layouts use steps; desktop layouts may show adjacent panels without changing the flow. The server creates automatic event timestamps in UTC; clients send no local time for ordinary actions. APIs return UTC instants. The app displays them in its device-only time-zone setting, or the device zone when unset. Appointment entry sends a selected local date/time, IANA zone, and UTC offset; the service-location equivalent is shown prominently.

## F1. Sign in and active location

The Tenant Admin creates staff with a temporary password. First login forces a password change. A user with several tenant memberships chooses one; a user assigned to several locations chooses an active location. The active location stays visible in the app header.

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

The list has date, time-zone, and location filters. Its date defaults to "today" in the effective app zone, with a zone override for this list; server code converts the selected local day to a half-open UTC range. A new appointment needs contact name, phone, local date/time, selected IANA zone, and reason; plate is optional. The form defaults to the effective app zone and allows an override for this appointment. The app sends local date/time, zone ID, and selected UTC offset. Server code checks that the offset matches the zone at that local time, rejects nonexistent daylight-saving times, uses the chosen offset to resolve ambiguous times, and stores the calculated UTC instant plus selected zone ID. The API returns the UTC instant and zone ID, without a separate local timestamp. Show the service-location equivalent prominently, plus the effective app-zone equivalent and, when available, the customer's or primary contact's preferred-zone equivalent. Do not guess a customer zone from phone or language. Customer and vehicle master records may be linked now or resolved at arrival. Editing and cancellation create server-timed history and audit events.

```mermaid
flowchart LR
  A["Appointment list: effective-zone day, optional zone override"] --> B["New appointment"]
  B --> C["Contact, local time, booking zone, reason, optional plate"]
  C --> D["Preview service-location time; send local time, zone, offset"]
  D --> H["Server validates and stores UTC instant plus selected zone"]
  H --> E{"Next action"}
  E -->|Edit or cancel| F["Update with history"]
  E -->|Vehicle arrived| G["Start intake"]
```

## F3. Find or create customer and vehicle

Search covers the current tenant across locations. Show possible duplicate customers/vehicles, but do not auto-merge them. A customer is an individual or organization. An organization requires a primary contact. Customer and contact time-zone preferences are optional and explicit. A vehicle has one current primary customer, with earlier associations retained.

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

Appointment details carry forward without duplicate entry; walk-ins start from an empty intake. Require the drop-off person's full name and phone. National ID/email are optional. Resolve customer/vehicle, capture the complaint and current odometer or a reason it is unavailable, and review before opening one visit at the active location. The receiving staff member and UTC time are recorded from the authenticated request and server application clock; the client sends no event time.

```mermaid
flowchart LR
  A["Appointment arrival or walk-in"] --> B["Resolve customer and vehicle"]
  B --> C["Confirm identifiers, odometer, complaint"]
  C --> D["Drop-off person and intake images"]
  D --> E["Review intake"]
  E --> F["Open visit at fixed location"]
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

The default Chief and Tenant Admin roles can close/cancel. Closure needs a result summary, reasons for pending checklist items, and the pickup person's name. The delivering staff member and UTC instant come from the authenticated server operation and server application clock; the client sends no event time. The client shows the returned UTC instant in its effective zone. Cancellation needs a reason and has no pickup event. A closed visit is read-only.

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

The Tenant Admin sees old and new values and supplies a mandatory reason. Keep the old historical value. Write the amendment, human-readable timeline event, and technical audit event atomically.

```mermaid
flowchart LR
  A["Locked visit or vehicle"] --> B["Admin amendment"]
  B --> C["Old value, new value, reason"]
  C --> D["Confirm"]
  D --> E["Amendment, timeline, audit"]
```

## F13. Manage maintenance templates

Tenant Admin edits Turkish, English, and Spanish labels and a mileage suggestion threshold. Publishing freezes a revision; existing operation copies remain unchanged. A change creates a new revision.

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

## F15. View audit

Tenant Admin filters their own tenant's audit by time, actor, location, record, or action. The detail shows old/new values, reason, and request ID where relevant. Filtering uses UTC ranges derived from dates in the effective app zone; displayed event times use that zone. Appointment day lists also default to the effective app zone but allow a list-specific zone override. Ordinary business reads are not audited; platform support reads are.

```mermaid
flowchart LR
  A["Audit list"] --> B["Filter"]
  B --> C["Event detail"]
  C --> D["Actor, time, before/after, request ID"]
```

## F16. Platform administration

The separate desktop package requires strong MFA. Platform Admin creates tenants and their first Tenant Admin. A support session requires tenant, reason, and expiry; it is read-only and every support read is audited. Platform identity is never a tenant role.

```mermaid
flowchart LR
  A["Separate platform desktop package"] --> B["MFA sign-in"]
  B --> C{"Action"}
  C -->|Provision| D["Tenant and initial Tenant Admin"]
  C -->|Support| E["Tenant, reason, expiry"]
  E --> F["Read-only support session"]
  F --> G["Audit every read"]
```

## F17. App time-zone setting

The time-zone setting belongs to this app installation, not the user account or tenant. By default the app follows the device zone. A user may select an IANA zone and preview a sample UTC instant before saving. Changing or resetting this setting immediately re-renders UTC event times and recalculates the default "today" filter; it does not change stored appointments or the zone selected for an existing booking. The appointment form and list can still override their zones for a single booking or list view.

```mermaid
flowchart LR
  A["App settings"] --> B["Time zone"]
  B --> C{"Display choice"}
  C -->|Follow device| D["Use current device zone"]
  C -->|Choose zone| E["Select IANA zone and preview time"]
  D --> F["Save on this device"]
  E --> F
  F --> G["Re-render times and recalculate today"]
```

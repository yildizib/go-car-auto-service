# Slice 3b — Operations, checklist and parts: design

Status: draft for user approval (issue #8). Parent spec: [PWA platform design](2026-12-29-pwa-platform-design.md) §11, slice 3, delivered in four parts: 3a templates and revisions (merged), **3b operations, checklist and parts** (this document), 3c media and visit closure/cancellation, 3d amendments and audit view. Normative sources: [PLAN.md](../../PLAN.md) "Service work", [ERD.md](../../ERD.md) §C, [FLOWS.md](../../FLOWS.md) F7, F8, F9. Builds on [slice 3a](2027-01-01-slice-3a-templates-design.md) and [slice 2](2026-12-31-slice-2-front-desk-design.md).

## Intent

Let a worker record what was done to a vehicle while its visit is open: a maintenance operation that copies a published checklist revision, or a free operation with a title and a note, plus the parts replaced. Every change keeps its actual actor and time. Because checklist labels are copied into the operation, later template edits never change a historical visit.

## Goals

- Schema from ERD §C: `service_operation`, `operation_checklist_item`, `operation_part`, with composite `(tenant_id, id)` foreign keys, forced RLS and audit triggers, as in slices 2 and 3a.
- **Maintenance operation:** choose a published revision, copy its title and item labels (TR/EN/ES) into the operation; mark each item `pending`, `done` or `not_applicable` (reason required for the last), recording who and when.
- **Free operation:** short title and a note, both required in this slice (the image alternative arrives with 3c).
- **Parts:** name, quantity greater than zero, optional code, attached to an operation; no stock, price or invoice effect.
- **Void** an operation or a part while the visit is open: the row stays, `voided_at` and actor are set, a timeline row is added.
- **Template suggestion:** for a visit, list published templates with the one whose `suggest_at_km` is the highest value not above the visit's odometer marked **suggested**; all others are listed under "other", sorted by code. No odometer reading (unavailable reason set) means no suggestion.
- Staff PWA: a **Work** section in the visit detail with the operations, their checklist and parts, and the add flows.
- One timeline (`record_history`) row per business event, committed with the write and the audit rows.

## Non-goals

- Images and media assets, OCR (3c); visit closure and cancellation, the pending-item closure explanation (3c); amendments of closed visits and the audit viewer (3d).
- Editing the checklist of an existing operation (adding or removing items), re-applying a different revision to an operation, or per-item notes, photos or parts (parts belong to the operation).
- Staff assignment, ownership of an operation, a work board, stock, prices, invoicing.

## Anti-goals

- A closed or canceled visit that accepts any new operation, checklist change or part. Closed records are locked.
- Copies that depend on the template after creation: no join to `template_item` is needed to render an operation.
- Role-name checks. Access is by permission keys and the visit's location only.
- A lost update: two workers changing the same item or operation must not silently overwrite each other.

## Approaches considered

1. **Chosen: the operation is the aggregate; checklist items and parts are sub-resources.** Small endpoints, one permission each, a per-item `version` for concurrency, one timeline row per event.
2. **Rejected: save the whole operation with one PUT.** Fewer endpoints, but per-item actor and time, the split between `checklist.update` and `operation.update_open`, and concurrent edits by two workers cannot be honoured.
3. **Rejected: maintenance only now, free work and parts later.** Smaller slice, but F7 and F8 share the same tables and the same parts flow; a second pass would reopen them.

## Design

### Data

- `service_operation(id, tenant_id, visit_id, kind, template_revision_id, title, note, created_by_membership_id, created_at, voided_at, voided_by_membership_id, version)`.
  - `kind` is `maintenance` or `free`. Maintenance requires `template_revision_id` and copies all three revision titles (`title_tr`, `title_en`, `title_es`) so any user sees the title in their own language; it has no free `title`. Free requires `title` (1–200 chars, trimmed) and a non-empty `note` (up to 4000 chars) and no revision.
  - A check constraint enforces the kind rules; `template_revision_id` references only published revisions (checked by the service; the 3a freeze trigger already guarantees the revision cannot change).
- `operation_checklist_item(id, tenant_id, operation_id, template_item_id, sort_order, label_tr, label_en, label_es, status, not_applicable_reason, updated_by_membership_id, updated_at, version)`.
  - `status` is `pending`, `done` or `not_applicable`. A check constraint requires a non-empty reason exactly when the status is `not_applicable`. `template_item_id` is a provenance link only.
  - Initial rows are `pending`, with `updated_by` the creator and `updated_at` the creation time.
- `operation_part(id, tenant_id, operation_id, part_name, part_code, quantity, added_by_membership_id, created_at, voided_at, voided_by_membership_id)`. `quantity` is `numeric(10,2)` greater than zero; `part_name` 1–200 chars.
- All instants are stored as UTC (`timestamptz`); the server clock is authoritative.
- Forced RLS and `audit_row_change()` triggers on all three tables.
- **Visit lock in the database:** a trigger on the three tables rejects INSERT, UPDATE and DELETE when the parent visit's status is not `open`, so closed and canceled visits are locked without exception. The API checks first and returns a clear error; the trigger is the guarantee, mirroring the freeze trigger of 3a.

### API (all under `/api/v1`, tenant-scoped, Zod contracts in `@ge/contracts`)

Visit-scoped writes need the visit to be `open` (`409 visit_not_open`) and to belong to the actor's active location (`403 wrong_location`, as for visits). Another tenant's ids return `404`.

| Route | Permission | Purpose |
| --- | --- | --- |
| `GET /visits/:id/operations` | `visit.read` | operations with checklist items and parts, oldest first |
| `GET /visits/:id/template-suggestions` | `visit.read` | published templates, one flagged `suggested` |
| `POST /visits/:id/operations` | `operation.create` (+ `checklist.apply` for maintenance) | create maintenance (`templateRevisionId`) or free (`title`, `note`) |
| `PATCH /visits/:id/operations/:opId` | `operation.update_open` | change title/note of a free operation, or the note of a maintenance one; `version` check |
| `POST /visits/:id/operations/:opId/void` | `operation.void_open` | void; `version` check |
| `PATCH /visits/:id/operations/:opId/items/:itemId` | `checklist.update` | set `status` and `reason`; `version` check |
| `POST /visits/:id/operations/:opId/parts` | `operation.update_open` | add a part |
| `POST /visits/:id/operations/:opId/parts/:partId/void` | `operation.update_open` | void a part |

- Maintenance creation requires an active template whose revision is published; an archived template yields `409 template_archived`. Copy is done in one transaction.
- Voiding an operation does not void its items or parts; the operation reads as voided and is read-only.
- Item and part changes on a voided operation return `409 operation_voided`.
- `visit.read` is the reading permission; there is no separate checklist-read key.
- Error codes: `visit_not_open`, `wrong_location`, `operation_voided`, `template_unavailable` (not found, not published or archived), `reason_required`, `version_conflict`, `invalid_kind_fields`, plus `404` for foreign ids.

### Suggestion rule

`GET /visits/:id/template-suggestions` returns `{ suggested: Entry | null, others: Entry[] }` where each entry has the template code, the published revision id and number, the three titles, `suggestAtKm` and the item count. With an odometer reading, `suggested` is the entry with the greatest `suggestAtKm` less than or equal to the reading (ties by code); templates without a threshold are never suggested. Everything else goes to `others`, sorted by folded code. The worker confirms; nothing is applied by the suggestion.

### Timeline and audit

- Audit rows come from `audit_row_change()` on the three tables.
- Timeline rows (`record_history`, `subject_type = 'visit'`, `visit_id` set, `location_id` the visit's): `operation.created`, `operation.voided`, `checklist.item.updated` (data: item label snapshot in TR, old and new status), `part.added`, `part.voided`. Each commits with its write; a failing history write rolls the business write back.

### Staff PWA

- Visit detail gains a **Work** section: operation cards (kind badge, title, creator and time), the checklist with three-state controls and a reason field for not applicable, the operation's note, its parts list with an add-part form, and Void actions with a confirmation.
- "Add operation" opens a chooser: **Maintenance** shows the suggested template first, then other templates, then confirms; **Free** asks for title and note.
- Controls are hidden or disabled by permission keys; when the visit is not open the whole section is read-only.
- A `version_conflict` shows the localized message and refreshes the operation; typed input is kept.
- All text through `@ge/i18n` with TR/EN/ES parity; item labels render in the active UI language. Visual parity with `docs/pwa-prototype` is checked after the UI task.

## Decisions (pending your approval)

- Operation as the aggregate with sub-resources (approach 1); checklist items and operations each carry their own `version`.
- Closed, canceled and voided states are enforced in the database as well as the API.
- Free operations need title and note in 3b; 3c relaxes this to "note or image".
- Nearest-threshold suggestion as you chose: the highest `suggest_at_km` not above the odometer.

## Calls made by the designer (for you to check)

- All three revision titles are copied into the operation, so titles show in each user's language and a revision can later be archived without losing them.
- Voiding an operation leaves its items and parts untouched but read-only; totals and history stay reconstructable.
- A part's `quantity` is decimal (two places) to allow litres; the unit is part of the free-text name.
- Adding parts needs `operation.update_open`, not a separate key, since the catalog has none and parts belong to the operation.
- A maintenance operation's note is optional; a free one's note is required and cannot be emptied by an update.
- The suggestion endpoint is per visit (it needs the odometer); `GET /templates/published` stays for management screens.

## Verification

- Integration tests (Testcontainers), two tenants:
  - isolation: another tenant's visit, operation, item and part ids return `404` and nothing changes;
  - lifecycle: create maintenance, mark items, create free, add and void parts, void an operation, with the timeline events and audit rows for each;
  - copy: editing or archiving the template afterwards does not change an existing operation;
  - closed and canceled visits reject every write (`visit_not_open`), and direct SQL as the application role cannot insert or update their operations, items or parts;
  - `not_applicable` without a reason is rejected by the API and by the database check;
  - two workers updating the same item: one succeeds, the other gets `version_conflict`;
  - `wrong_location`, a draft or unpublished revision, and an archived template are rejected;
  - suggestion: threshold boundaries (below the lowest, equal, between, above the highest), no odometer, templates without a threshold, tie by code;
  - a failing history write rolls back the business write;
  - permissions: each route needs its key; Reception and Technician defaults can do all of 3b; a read-only role cannot write.
- Contract schema unit tests; Staff PWA tests for the Work section (add flows, three-state control, reason, void confirmations, read-only visit, conflict message).
- End-to-end: Reception opens a visit, adds a maintenance operation from the suggested template, marks items, adds a part, adds a free operation (`e2e/tests/`).
- Visual parity with `docs/pwa-prototype` after the UI task.

## Left to the builder

- Exact column types, index and constraint names; how the three-state control is laid out on a phone; test fixtures.
- Whether `GET /visits/:id` also embeds the operations (the detail screen may call `/operations` separately).

# Slice 3a — Checklist templates and revisions: design

Status: draft for user approval (issue #6). Parent spec: [PWA platform design](2026-12-29-pwa-platform-design.md) §11, slice 3, which is delivered in four parts: **3a templates and revisions** (this document), 3b operations, checklist and parts, 3c media and visit closure/cancellation, 3d amendments and audit view. Normative sources: [PLAN.md](../../PLAN.md) "Service work", [ERD.md](../../ERD.md) §C and §D, [FLOWS.md](../../FLOWS.md) F13. Builds on [slice 1](2026-12-30-slice-1-identity-tenancy-design.md) and [slice 2](2026-12-31-slice-2-front-desk-design.md).

## Intent

Let a Tenant Admin define the maintenance checklists a workshop uses, in Turkish, English and Spanish, and publish them as frozen revisions. Slice 3b will copy a published revision into a visit's maintenance operation; because published revisions never change, historical visits stay exactly as they were done.

## Goals

- Schema from ERD §C for templates only: `checklist_template`, `template_revision`, `template_item`, with composite `(tenant_id, id)` foreign keys and forced RLS as in slices 1 and 2.
- Template lifecycle (FLOWS F13): create a template, edit a **draft** revision, **publish** it (freezes it), start a **new draft** from the latest published revision, **archive** and restore a template.
- Three-language labels: every revision title and every item label has TR, EN and ES text, all required to publish.
- Optional mileage suggestion threshold `suggest_at_km` per revision, stored and returned; the suggestion logic itself belongs to 3b.
- Staff PWA **Templates** tab for users with `template.manage` (Tenant Admin by default), TR/EN/ES.
- Database audit triggers on the three new tables and one timeline row per publish and archive event.
- Tests: two tenants, concurrent publish, frozen-revision protection; see Verification.

## Non-goals

- Operations, checklist progress, parts, media, closure, cancellation (3b, 3c); amendments and the audit viewer (3d).
- Choosing or suggesting a template for a visit (3b). A read endpoint lists published revisions with their thresholds so 3b can build on it.
- Deleting templates or revisions, importing templates, sharing templates between tenants.
- Translating text automatically. Staff-entered text stays as typed.

## Anti-goals

- A published revision that can still change. Not in the API, not by direct SQL as the application role.
- A second source of truth for copies: operations will snapshot labels (ERD §C), so nothing in this slice may rely on later template edits reaching old visits.
- Role-name checks. Access is `template.manage` only.

## Approaches considered

1. **Chosen: draft revision, then publish.** A new revision starts as a draft (`published_at` null), is edited freely, and "Publish" freezes it. Changing a published template means creating a new draft from its latest published revision. At most one draft per template.
2. **Rejected: every save creates a published revision.** Simpler, but a half-finished edit cannot exist and every typo fix consumes a revision number.
3. **Rejected: edit in place until first use, then fork.** The rule is implicit; an admin cannot tell what is locked, and a concurrent first use creates races.

## Design

### Data

- `checklist_template(id, tenant_id, code, status, version, created_at, updated_at)`. `code` is a short identifier unique per tenant (case-folded); `status` is `active` or `archived`.
- `template_revision(id, tenant_id, template_id, revision_no, title_tr, title_en, title_es, suggest_at_km, published_at, published_by, version, created_at, updated_at)`. `revision_no` is 1, 2, 3… per template. `suggest_at_km` is a positive integer or null. `published_at` null means draft.
- `template_item(id, tenant_id, revision_id, sort_order, label_tr, label_en, label_es)`. `sort_order` is unique within a revision.
- Constraints: one draft per template (partial unique index on `template_id` where `published_at is null`); `revision_no` unique per template; all three title columns and label columns non-empty after trimming.
- **Freeze enforced in the database.** A trigger rejects UPDATE or DELETE on a `template_revision` row whose `published_at` is not null, and INSERT, UPDATE or DELETE on `template_item` rows whose revision is published. The API checks first and returns a clear error; the trigger is the guarantee.
- RLS is forced on all three tables, scoped by `app.tenant_id`, like every slice 2 table. A template belongs to the tenant, not to a location; any active location may use it.
- Migration `0005_templates` (schema) and the RLS and audit parts in the same style as `0004`.

### API (all under `/api/v1`, tenant-scoped, Zod contracts in `@ge/contracts`)

Write endpoints need `template.manage`. Reading published revisions needs `visit.read` or `template.manage` so 3b screens can use it without granting management.

- `GET /templates` list with status filter; each entry carries the template, its latest published revision (if any) and whether a draft exists.
- `POST /templates` create a template with `code` and a first draft revision (titles, optional threshold, items).
- `GET /templates/:id` the template with all revisions and items.
- `PATCH /templates/:id/revisions/:revisionId` replace the content of a **draft** (titles, `suggest_at_km`, ordered items) with `version` check.
- `POST /templates/:id/revisions` start a new draft from the latest published revision (`409 draft_exists` when one is open).
- `POST /templates/:id/revisions/:revisionId/publish` freeze the draft: sets `published_at`, `published_by`, writes the timeline row; rejects empty checklists and missing languages.
- `DELETE /templates/:id/revisions/:revisionId` discard a draft (the only delete in this slice; a revision with `revision_no` 1 and no published predecessor discards the template too only if it is still a draft-only template).
- `POST /templates/:id/archive` and `POST /templates/:id/restore`.
- `GET /templates/published` published revisions of active templates with title, threshold and item count, for 3b.
- Error codes: `template_code_taken`, `draft_exists`, `revision_not_draft` (frozen), `revision_incomplete` (missing language or no items), `version_conflict`, `template_archived`, and the usual `404` for other tenants' ids.

### Audit and timeline

- Audit rows come from the existing `audit_row_change()` trigger attached to the three tables, as in slice 2.
- One `record_history` row on `template.revision.published`, `template.archived` and `template.restored`, with `subject_type = 'template'`, `visit_id` null, written in the same transaction by the use case. The history writer's subject type union gains `'template'`; the customer/vehicle/visit history views are unaffected. Draft edits are audit-only (technical), not timeline, because they are not yet business facts.

### Staff PWA

- **Templates** tab beside Users, Roles and Locations in the Team area, shown when the user has `template.manage` (the existing permission-gated tab pattern).
- List with status and "has draft" markers; editor with three-language title fields, threshold and an orderable item list; Publish with a confirmation that states the revision becomes read-only; new draft from a published template; archive/restore.
- Language fields are shown together (TR, EN, ES) so none is forgotten; Publish is disabled until all are filled.
- All UI text through `@ge/i18n` with TR/EN/ES parity. Visual parity with `docs/pwa-prototype` is checked after the UI task.

## Decisions (pending your approval)

- Draft-then-publish lifecycle (approach 1); one draft per template.
- All three languages and at least one item are required to publish; a draft may be incomplete.
- Template `code` is unique per tenant and cannot be changed after creation.
- Published revisions are frozen by a database trigger as well as by the API.

## Calls made by the designer (for you to check)

- Reading published revisions is allowed with `visit.read` so Reception and Technician can later pick a template in 3b without `template.manage`.
- Discarding a draft is allowed; discarding a published revision never is. A template whose only revision is a discarded first draft is removed with it, since nothing ever referenced it.
- Archiving hides a template from `/templates/published` but existing operations keep referencing their revision.
- The mileage threshold is a plain integer of kilometres; unit conversion and "suggest the best match" logic are 3b's.
- Draft edits send the whole draft content (titles, threshold, items) in one `PATCH` rather than per-item calls; simpler concurrency with one `version`.

## Verification

- Integration tests (Testcontainers), two tenants:
  - isolation: guessed ids and the published list across tenants return nothing and write nothing;
  - lifecycle: create, edit draft, publish, new draft from published, second draft rejected, discard draft;
  - frozen revision: API returns `revision_not_draft`, and direct SQL as the application role cannot update or delete a published revision or its items;
  - two concurrent publishes of the same draft: exactly one succeeds;
  - concurrent draft edits return `version_conflict`;
  - publish validation: missing language, empty items, non-positive threshold;
  - `code` uniqueness per tenant, case-folded;
  - archive/restore and the published list excluding archived templates;
  - audit rows for the new tables and the three timeline events commit and roll back with the business write;
  - permission: Reception and Technician cannot manage; they can read the published list.
- Contract schema unit tests; Staff PWA tests for the Templates tab (editor, three-language validation, publish confirmation, archive).
- End-to-end: Tenant Admin creates a template in three languages, publishes it, starts a new draft and publishes revision 2 (`e2e/tests/`).
- Visual parity with `docs/pwa-prototype` after the UI task.

## Left to the builder

- Exact column types and index names; the shape of the editor's item reordering control; test fixtures.
- Whether `/templates/published` also returns items (3b can request them by id if not).

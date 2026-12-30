# Slice 3b — Operations, Checklist and Parts Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans (inline, no subagents) to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** On an open visit a worker can add a maintenance operation (copying a published checklist revision, with a mileage-based suggestion) or a free operation (title and note), mark checklist items `pending`/`done`/`not_applicable` with reasons, add and void replaced parts, and void an operation; every change keeps its actor and time and lands in the timeline and audit log.

**Architecture:** Extends the `service-work` server area with `operations/` (controller + service, same `@Tx()` / `@RequirePermissions` pattern as templates). Three tenant tables with forced RLS, audit triggers and a database trigger that locks them once the parent visit is not `open`. The staff visit detail gains a "Work" section.

**Tech Stack:** NestJS 12 + Fastify, nestjs-zod, Drizzle ORM + PostgreSQL (Testcontainers), `@ge/contracts` (zod), orval API client, React + TanStack Query, `@ge/i18n` (tr/en/es), Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2027-01-02-slice-3b-operations-design.md` (binding). Also `docs/PLAN.md` "Service work", `docs/FLOWS.md` F7–F9, `docs/ERD.md` §C, and the 3a design for template rules.

## Global Constraints

- Branch `codex/feature/operations-8`, issue #8. Commit subject `#8: <summary>`; message ends with `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`, a blank line, then a last line `AI-claude-sonnet-5-5`. No push, PR or merge unless the user asks.
- **Run every shell command through `rtk`** (use `pnpm run typecheck`; `rtk pnpm typecheck` prints tsc help). Before each task-done: `pnpm lint && pnpm run typecheck && pnpm test`, plus `pnpm --filter @ge/server test:int` when the task touches the server.
- After changing `@ge/contracts` or `@ge/i18n`, run `pnpm --filter <pkg> build`. After changing server routes, run `pnpm api:generate`, commit the generated files, then `pnpm api:check` must report up to date.
- Every new tenant table: `tenant_id`, composite `(tenant_id, id)` unique, composite tenant FKs, `ENABLE`+`FORCE` RLS with `tenant_isolation` (`ge_app`) and `platform_all` (`ge_platform`) policies, and an `audit_row_change()` trigger. `test/db/rls-guard.int.test.ts` must stay green. Next migrations are `0007` (generated) and `0008` (hand-written RLS, audit, lock trigger).
- A foreign-tenant id returns `404`. A stale `version` returns `409 { code: 'version_conflict' }`. All instants are UTC `timestamptz`; the server clock is authoritative.
- Writes need the visit to be `open` (`409 visit_not_open`) and the actor's `activeLocationId` to equal the visit's `locationId` (`403 wrong_location`). Routes use `@RequireActiveLocation()` for writes; reads need only `visit.read`.
- Permissions: create needs `operation.create` (and `checklist.apply` for maintenance); operation patch, parts add/void need `operation.update_open`; operation void needs `operation.void_open`; item update needs `checklist.update`; reads need `visit.read`. `@RequirePermissions` requires all listed keys; any-of checks live in the controller.
- Free operation: `title` 1–200 trimmed chars and `note` 1–4000 trimmed chars, no revision. Maintenance: `templateRevisionId` of a published revision of an active template; copies all three titles and all item labels; optional note up to 4000. Part: `partName` 1–200, `partCode` optional up to 100, `quantity` > 0 and ≤ 100000 with at most two decimals. `not_applicable` needs a trimmed reason of 1–500 chars; other states clear the reason.
- Timeline events (`subject_type 'visit'`, `visit_id` set, visit's `location_id`): `operation.created`, `operation.voided`, `checklist.item.updated`, `part.added`, `part.voided`.
- No secrets or personal paths in the repo. Docs change in the same task as behaviour.
- Visual parity with `docs/pwa-prototype`: run `pnpm --filter @ge/e2e test:visual` after the UI task (Task 5).

## Review Focus

1. **Writes on a closed or canceled visit, by API and by direct SQL.**
   - Expected: every write route returns `409 visit_not_open`; SQL as `ge_app` cannot insert, update or delete operations, items or parts of that visit.
   - Tests: Task 1 (trigger), Task 3 (API).
2. **Two workers changing the same checklist item (or voiding the same part) at once.**
   - Expected: exactly one `200`, the other `409 version_conflict`; one timeline row.
   - Test: Task 3 (`Promise.all`).
3. **Template edited, new revision published or template archived after an operation was created.**
   - Expected: the operation's labels and titles are unchanged; an archived template cannot start a new operation (`409 template_unavailable`).
   - Test: Task 3.
4. **Odd odometer and threshold inputs for the suggestion.**
   - Expected: reading below the lowest threshold, equal to one, between two, above the highest; no reading (reason only); templates without threshold; two templates with the same threshold (lower folded code wins); archived and draft-only templates never offered.
   - Test: Task 3.
5. **Cross-tenant and wrong-location access by guessed ids.**
   - Expected: tenant-A token with tenant-B visit, operation, item or part ids → `404` and no change; a worker at another location of the same tenant → `403 wrong_location` on writes.
   - Tests: Task 4 (`operations-isolation.int.test.ts`), Task 3.

---

### Task 1: Operation schema, visit lock trigger, RLS, audit

**Files:**
- Create: `apps/server/src/db/schema/operations.ts`; `apps/server/drizzle/0007_operations.sql` (generated) and `0008_operations_rls_audit.sql` (`drizzle-kit generate --custom --name operations_rls_audit`); `apps/server/test/db/operations-schema.int.test.ts`.
- Modify: `apps/server/src/db/schema/index.ts`, `apps/server/test/support/seed.ts` (add `visit`, `operation`, `checklistItem`, `part` helpers), `docs/ERD.md` §C (columns as designed: three title columns and `version` on operation, `version` on item, `created_at`/`voided_by` on part).

**Interfaces:**
- Produces Drizzle tables `serviceOperation`, `operationChecklistItem`, `operationPart` and enums `operationKind` (`maintenance|free`), `checklistItemStatus` (`pending|done|not_applicable`).
- Columns exactly as in the spec "Data" section. Constraints: kind check (maintenance ⇒ `template_revision_id` not null and `title` null and the three titles not null; free ⇒ `title` and `note` not null, revision and titles null); item check (`not_applicable` ⇔ non-empty reason); `quantity > 0`; unique `(operation_id, sort_order)`; composite FKs `(tenant_id, visit_id)` → `service_visit`, `(tenant_id, template_revision_id)` → `template_revision`, `(tenant_id, operation_id)` → `service_operation`, `(tenant_id, template_item_id)` → `template_item`, membership FKs. No `ON DELETE CASCADE`.
- Seed helpers return ids: `seed.visit(tenantId, locationId, { status?, odometerKm? })` (creates the customer and vehicle it needs), `seed.operation(tenantId, visitId, { kind, ... })`, `seed.checklistItem(tenantId, operationId, { sortOrder, status? })`, `seed.part(tenantId, operationId, { quantity? })`.
- `0008`: RLS and policies for the three tables; audit triggers; one `BEFORE INSERT OR UPDATE OR DELETE` trigger function `reject_when_visit_not_open()` attached to all three tables, resolving the visit through the operation (`service_operation.visit_id` directly, items and parts via `operation_id`) and raising `visit_not_open` when the visit status is not `open`.

- [ ] **Step 1: Write the failing integration test `operations-schema.int.test.ts`:**
  - all three tables have RLS enabled and forced; a tenant-A session sees zero tenant-B rows by direct SQL; a cross-tenant FK insert fails;
  - kind check: a free operation without note, a maintenance operation without revision, and a free operation with a revision all fail;
  - item check: `not_applicable` with no or blank reason fails; `done` with a reason fails; duplicate `(operation_id, sort_order)` fails;
  - part `quantity = 0` and `-1` fail;
  - as `ge_app`: insert/update/delete of an operation, item and part under a **closed** visit and a **canceled** visit fail with `visit_not_open`; the same under an open visit succeed;
  - audit: inserting an operation writes an `audit_event` with tenant, actor and request id.
- [ ] **Step 2:** Run `rtk pnpm --filter @ge/server test:int operations-schema`. Expected: FAIL (tables missing).
- [ ] **Step 3:** Implement the Drizzle schema, generate `0007`, hand-write `0008`, add the seed helpers, update the ERD.
- [ ] **Step 4:** Run the same test plus `rls-guard` and `rtk pnpm --filter @ge/server exec drizzle-kit check`. Expected: PASS.
- [ ] **Step 5:** Commit `#8: add operation tables, RLS, audit and visit lock`.

---

### Task 2: Operation contracts

**Files:**
- Create: `packages/contracts/src/schemas/operations.ts`, `packages/contracts/src/schemas/operations.test.ts`.
- Modify: `packages/contracts/src/index.ts` (export).

**Interfaces:**
- Produces (zod schema + inferred type each): `CreateOperationRequestSchema` (discriminated on `kind`: `maintenance { templateRevisionId: uuid, note?: string }` | `free { title, note }`), `UpdateOperationRequestSchema` (`version`, optional `title`, `note`), `VoidRequestSchema` (`version`), `UpdateChecklistItemRequestSchema` (`version`, `status`, `reason?`; refinement: reason required and trimmed for `not_applicable`, forbidden otherwise), `AddPartRequestSchema`, `ChecklistItemViewSchema`, `PartViewSchema`, `OperationViewSchema` (id, visitId, kind, titles `{tr,en,es}|null`, `title|null`, `note|null`, `templateRevisionId|null`, `createdBy` display name, `createdAt`, `voidedAt|null`, `version`, `items[]`, `parts[]`; items carry labels `{tr,en,es}`, status, reason, `updatedBy` name, `updatedAt`, `version`; parts carry name, code, quantity, `addedBy`, `createdAt`, `voidedAt|null`), `TemplateSuggestionEntrySchema` (`templateCode`, `revisionId`, `revisionNo`, titles, `suggestAtKm|null`, `itemCount`), `TemplateSuggestionsSchema` (`suggested|null`, `others[]`). Quantity travels as a number.

- [ ] **Step 1: Write the failing test `operations.test.ts`:** free request needs trimmed non-empty title and note (whitespace-only rejected, 201-char title and 4001-char note rejected); maintenance request rejects `title`; `not_applicable` without reason and `done` with reason rejected; `quantity` of `0`, `-1`, `1.234` and `100000.01` rejected, `0.5` and `2` accepted; part name of 201 chars rejected.
- [ ] **Step 2:** Run `rtk pnpm --filter @ge/contracts test operations`. Expected: FAIL.
- [ ] **Step 3:** Implement the schemas; reuse the existing error-response schema.
- [ ] **Step 4:** Run `rtk pnpm --filter @ge/contracts test` then `pnpm --filter @ge/contracts build`. Expected: PASS.
- [ ] **Step 5:** Commit `#8: add operation contracts`.

---

### Task 3: Operations API

**Files:**
- Create: `apps/server/src/service-work/operations/operations.service.ts`, `operations.controller.ts`, `suggestions.ts` (pure function), `apps/server/test/service-work/operations.int.test.ts`, `apps/server/src/service-work/operations/suggestions.test.ts`.
- Modify: `apps/server/src/service-work/service-work.module.ts`, `apps/server/src/front-desk/history/history.writer.ts` (only if the event-code union needs the new codes), `apps/server/test/service-work/helpers.ts` (add `technician` user with the Work keys plus `visit.read`, and a second location user).

**Interfaces:**
- `suggestTemplates(entries: TemplateSuggestionEntry[], odometerKm: number | null): { suggested: TemplateSuggestionEntry | null; others: TemplateSuggestionEntry[] }` — pure; greatest `suggestAtKm ≤ odometerKm` (ties: lower folded code) is suggested; `others` sorted by folded code; no reading ⇒ nothing suggested.
- `OperationsService` methods, each `(tx, actor, visitId, ...)` returning contract views: `list`, `suggestions`, `create`, `update`, `void`, `updateItem`, `addPart`, `voidPart`. A private `loadOpenVisit(tx, actor, visitId)` locks the visit row `FOR UPDATE`, returns `404` for foreign ids, `409 visit_not_open`, `403 wrong_location`. Item, part and operation updates are conditional UPDATEs on `(id, version)`; a miss re-reads to choose `404` vs `409 version_conflict`. Voided operation ⇒ `409 operation_voided`. Maintenance create resolves the revision and its template (`409 template_unavailable` unless published and template active), copies titles and items in one statement each. Each write records history through `HistoryWriter.record` in the same transaction.
- Controller routes exactly as in the spec table, under `visits/:id/...`.

- [ ] **Step 1: Write the failing unit test `suggestions.test.ts`** for the Review Focus 4 cases (below lowest, equal, between, above highest, no reading, no threshold, tie by code, `others` ordering).
- [ ] **Step 2: Write the failing integration test `operations.int.test.ts`** (two tenants):
  - lifecycle: create maintenance → items copied pending in order with all three languages; mark `done`, `not_applicable` with reason, back to `pending`; create free; add parts (quantity `0.5`), void a part, void an operation; each emits its timeline event with the actor, and exactly one audit row per business row change;
  - copy stability: after creating, edit the template into a new published revision and archive it → the operation still returns the original labels; creating a new maintenance operation from the archived template → `409 template_unavailable`; an unpublished draft revision id → `409 template_unavailable`;
  - closed and canceled visits (seeded) reject create, patch, void, item update, part add and part void with `409 visit_not_open`;
  - validation: free without note → `400`; `not_applicable` without reason → `400`; maintenance with `title` → `400`; item of another operation in the path → `404`;
  - concurrency: two `Promise.all` item updates with the same `version` → one `200`, one `409 version_conflict`; same for voiding one part;
  - voided operation: item update and part add → `409 operation_voided`;
  - location: a worker whose active location differs from the visit's → `403 wrong_location` on writes, reads allowed;
  - permissions: each route returns `403 { missing }` without its key; maintenance create needs `checklist.apply` too; a `visit.read`-only user can read operations and suggestions;
  - rollback: a forced failure after the business write leaves no operation, audit or timeline row;
  - suggestions endpoint: visit with odometer 32,000 and published thresholds 15,000 and 30,000 → the 30,000 template is `suggested`; a visit with only an unavailable-reason → `suggested: null`.
- [ ] **Step 3:** Run both. Expected: FAIL.
- [ ] **Step 4:** Implement the pure function, service, controller and module wiring.
- [ ] **Step 5:** Run `rtk pnpm --filter @ge/server test:int operations` and `rtk pnpm --filter @ge/server test suggestions`. Expected: PASS.
- [ ] **Step 6:** Commit `#8: add operations API with checklist, parts and suggestions`.

---

### Task 4: Isolation suite, OpenAPI and API client

**Files:**
- Create: `apps/server/test/service-work/operations-isolation.int.test.ts`.
- Modify: OpenAPI snapshot/tests under `apps/server/test/openapi/` if routes are enumerated there; generated `packages/api-client` files.

**Interfaces:** Produces orval hooks used by Task 5: `useListOperations`, `useGetTemplateSuggestions`, `useCreateOperation`, `useUpdateOperation`, `useVoidOperation`, `useUpdateChecklistItem`, `useAddPart`, `useVoidPart` (operation ids set in the controller).

- [ ] **Step 1: Write the failing test** `operations-isolation.int.test.ts`: two seeded tenants each with an operation, item and part; a tenant-A token on every tenant-B id (list, suggestions, patch, void, item, part add, part void) returns `404` and a following SQL count shows tenant-B rows unchanged; tenant-B lists never contain A's rows.
- [ ] **Step 2:** Run `rtk pnpm --filter @ge/server test:int operations-isolation`. Expected: FAIL only if a route leaks; otherwise record that it passes immediately (RLS from Task 1 is the guard) and keep the test.
- [ ] **Step 3:** Run `pnpm api:generate`, commit generated files, run `pnpm api:check`. Expected: "api-client is up to date"; OpenAPI tests pass.
- [ ] **Step 4:** Commit `#8: add operation isolation tests and API client`.

---

### Task 5: Work section in the staff PWA

**Files:**
- Create in `apps/staff/src/front-desk/visits/work/`: `work-section.tsx`, `operation-card.tsx`, `add-operation.tsx`, `checklist-item-row.tsx`, `part-form.tsx`, `use-work-error.ts`, `work-section.test.tsx`; fixtures in the existing staff test fixtures.
- Modify: `apps/staff/src/front-desk/visits/visit-detail.tsx` (render `<WorkSection visitId status />` below the handovers), `packages/i18n/src/locales/{tr,en,es}/common.json` (`work` group; run `pnpm --filter @ge/i18n build`).

**Interfaces:**
- `WorkSection({ visitId: string; visitStatus: 'open'|'closed'|'canceled' })`. Shows operations oldest first. Controls render only when the visit is `open` and the user holds the matching key (via the existing permissions hook). Item control is three buttons (pending/done/not applicable) with `aria-pressed`; choosing not applicable reveals a required reason field and saves on confirm. Add operation: chooser "Maintenance" (suggested template first and marked, then others; confirm step) or "Free" (title, note). Part form: name, quantity, optional code. Void operation/part ask for confirmation. `version_conflict` shows the localized message and refetches; typed input stays. Item labels, template titles render in the active i18n language.

- [ ] **Step 1: Write the failing test `work-section.test.tsx`** with the existing `stubApi`/`renderApp` harness: operations render with actors and times; marking an item done sends `PATCH` with the item `version`; not applicable needs a reason before enabling save; maintenance chooser lists the suggested template first; free form requires title and note; part form rejects `0`; closed visit shows no controls; a user without `operation.create` has no Add button; `409 version_conflict` shows the message and refetches; void asks for confirmation.
- [ ] **Step 2:** Run `rtk pnpm --filter @ge/staff test work-section`. Expected: FAIL.
- [ ] **Step 3:** Implement the components and i18n keys with TR/EN/ES parity (the existing parity test must pass).
- [ ] **Step 4:** Run `rtk pnpm --filter @ge/staff test`, then `pnpm --filter @ge/e2e test:visual` after rebuilding the stack (`docker compose up -d --build api proxy`). Expected: PASS; compare the visit detail with `docs/pwa-prototype` and note differences in the ledger.
- [ ] **Step 5:** Commit `#8: add work section to the visit detail`.

---

### Task 6: End-to-end flow and documentation closure

**Files:**
- Create: `e2e/tests/operations.spec.ts`.
- Modify: `docs/PLAN.md` (slice 3b paragraph), `docs/FLOWS.md` (F7–F9 status codes, free-work note-only until 3c), `docs/ERD.md` (final), `docs/WORKFLOW.md` if it lists acceptance suites, `README.md` (slice 3b paragraph).

- [ ] **Step 1: Write the failing e2e** (desktop only, like the other specs; **one** staff sign-in because of the 10/min/IP limit): through the stack helpers a Tenant Admin publishes a template with a threshold and a Reception user opens a visit with an odometer reading above it (via API helpers, not UI); Reception signs in once, opens the visit, adds a maintenance operation from the suggested template, marks one item done and one not applicable with a reason, adds a part, adds a free operation with a note, voids the part, and sees actor names. A read-only user is not exercised (covered by tests).
- [ ] **Step 2:** Rebuild the stack (`docker compose up -d --build api proxy`), run `rtk pnpm --filter @ge/e2e exec playwright test operations`. Expected: FAIL before routes are served, then fix gaps.
- [ ] **Step 3:** Update docs (acceptance references `apps/server/test/service-work/` and `e2e/tests/operations.spec.ts`; README states how to try slice 3b locally).
- [ ] **Step 4:** Run everything: `pnpm lint && pnpm run typecheck && pnpm test && pnpm --filter @ge/server test:int && pnpm --filter @ge/e2e exec playwright test && pnpm --filter @ge/e2e test:visual && pnpm format:check && pnpm api:check` and `pnpm --filter @ge/server exec drizzle-kit check`. Expected: all PASS; only `proxy` publishes ports.
- [ ] **Step 5:** Commit `#8: add operations end-to-end test and close slice 3b docs`.

---

## Self-review

- **Spec coverage:** tables, constraints, visit lock, RLS, audit → T1; contracts and validation limits → T2; maintenance and free creation, copy, item states and reasons, parts, void, suggestion, timeline, location and permission rules, concurrency → T3; isolation and client → T4; Work section → T5; end-to-end and docs → T6. Non-goals (media, closure, amendments, checklist editing, ownership) have no task, as intended.
- **Type consistency:** schema names from T2 are the DTOs in T3 and the hooks in T4/T5; `suggestTemplates` entries use `TemplateSuggestionEntry` from T2; seed helpers from T1 are used in T3/T4.
- **Review Focus:** items 1–5 each have a named test (T1+T3, T3, T3, T3, T4+T3).
- **Proportion:** six tasks against a short design; code left to signatures and test assertions.

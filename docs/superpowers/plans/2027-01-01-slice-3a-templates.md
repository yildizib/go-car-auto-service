# Slice 3a — Checklist Templates and Revisions Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans (inline, no subagents) to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A Tenant Admin can create maintenance checklist templates in Turkish, English and Spanish, edit a draft revision, publish it (freezing it), start a new draft from a published revision, and archive or restore templates; Reception and Technician can read the published list.

**Architecture:** A new `service-work` server area (`apps/server/src/service-work/templates/`, controller + service, same `@Tx()` / `@RequirePermissions` pattern as `tenant-admin`) that 3b to 3d will extend. Three tenant tables with forced RLS, audit triggers and a database freeze trigger. One new "Templates" tab in the existing staff Team page.

**Tech Stack:** NestJS 12 + Fastify, nestjs-zod, Drizzle ORM + PostgreSQL (Testcontainers), `@ge/contracts` (zod), orval API client, React + TanStack Query, `@ge/i18n` (tr/en/es), Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2027-01-01-slice-3a-templates-design.md` (binding). Also `docs/PLAN.md` "Service work", `docs/FLOWS.md` F13, `docs/ERD.md` §C/§D.

## Global Constraints

- Branch `codex/feature/templates-6`, issue #6. Commit subject `#6: <summary>`; message ends with `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`, a blank line, then a last line `AI-claude-sonnet-5-5`. No push, PR or merge unless the user asks.
- **Run every shell command through `rtk`** (use `pnpm run typecheck`; `rtk pnpm typecheck` prints tsc help). Before each task-done: `pnpm lint && pnpm run typecheck && pnpm test`, plus `pnpm --filter @ge/server test:int` when the task touches the server.
- After changing `@ge/contracts` or `@ge/i18n`, run `pnpm --filter <pkg> build` (consumers read `dist`). After changing server routes, run `pnpm api:generate`; `pnpm api:check` must report up to date.
- Every new tenant table: `tenant_id`, composite `(tenant_id, id)` unique, composite tenant FKs, `ENABLE`+`FORCE` RLS with `tenant_isolation` (`ge_app`) and `platform_all` (`ge_platform`) policies, and an audit trigger using `audit_row_change()`. `test/db/rls-guard.int.test.ts` must stay green.
- Mutable rows carry `version bigint not null default 1`, `created_at`, `updated_at`. A foreign-tenant id is invisible through RLS and returns `404`, never `403`. A stale `version` returns `409 { code: 'version_conflict' }`.
- Write endpoints need `template.manage`. `GET /templates/published` needs `visit.read` or `template.manage`. Templates belong to the tenant, not a location; no `@RequireActiveLocation`.
- A published revision (and its items) can never change: not through the API, and not through SQL as `ge_app` (a trigger rejects it).
- Titles and item labels in all three languages are required to publish; a draft may be incomplete. `suggest_at_km` is null or an integer from 1 to 2,000,000. A revision has 1 to 200 items to publish.
- No secrets or personal paths in the repo. Docs change in the same task as behaviour.
- Visual parity with `docs/pwa-prototype`: run `pnpm --filter @ge/e2e test:visual` after the UI task (Task 5).

## Review Focus

1. **Cross-tenant access to templates by guessed id, and through the published list.**
   - Expected: tenant-A token with a tenant-B template or revision id → `404`; `/templates` and `/templates/published` never show B rows; B writes touch nothing.
   - Tests: Task 4 (`templates-isolation.int.test.ts`), Task 1 (direct SQL).
2. **Two admins publishing the same draft at once.**
   - Expected: exactly one `200`; the other `409 revision_not_draft` (or `version_conflict`); the revision has one `published_at` and one timeline row.
   - Test: Task 3 (`Promise.all`).
3. **Mutating a published revision through any route.**
   - Expected: API returns `409 revision_not_draft`; direct SQL as `ge_app` cannot UPDATE or DELETE the revision or INSERT/UPDATE/DELETE its items.
   - Tests: Task 1 (trigger), Task 3 (API).
4. **Incomplete or odd content at publish.**
   - Expected: a missing or whitespace-only Spanish title, an empty item list, a label of only spaces, `suggest_at_km` of `0`, `-5` or `1.5`, and more than 200 items are rejected with `400` (or `409 revision_incomplete` for a draft saved incomplete); a valid revision publishes.
   - Tests: Task 2 (schemas), Task 3.
5. **Turkish letters and case in the template code.**
   - Expected: `YAG-BAKIM`, `yag-bakim` and `Yağ-Bakım` cannot coexist in one tenant (`409 template_code_taken`); the same code in another tenant is fine; the code cannot be changed after creation.
   - Test: Task 3.

---

### Task 1: Template schema, freeze trigger, RLS, audit

**Files:**
- Create: `apps/server/src/db/schema/templates.ts`; `apps/server/drizzle/0005_templates.sql` (generated) and `0006_templates_rls_audit.sql` (`drizzle-kit generate --custom --name templates_rls_audit`); `apps/server/test/db/templates-schema.int.test.ts`.
- Modify: `apps/server/src/db/schema/index.ts`, `apps/server/test/support/seed.ts` (add `template`, `templateRevision`, `templateItem` seed helpers), `docs/ERD.md` §C.

**Interfaces:**
- Produces Drizzle tables `checklistTemplate`, `templateRevision`, `templateItem`.
- Columns (spec "Data"): `checklist_template(id, tenant_id, code, normalized_code, status active|archived, version, created_at, updated_at)`; `template_revision(id, tenant_id, template_id, revision_no, title_tr, title_en, title_es, suggest_at_km null, published_at null, published_by_membership_id null, version, created_at, updated_at)`; `template_item(id, tenant_id, revision_id, sort_order, label_tr, label_en, label_es)`.
- Constraints: unique `(tenant_id, normalized_code)`; unique `(template_id, revision_no)`; partial unique index on `template_id` where `published_at is null` (one draft per template); unique `(revision_id, sort_order)`; `suggest_at_km` check `> 0`.
- Seed helpers return ids: `seed.template(tenantId, { code, status? })`, `seed.templateRevision(tenantId, templateId, { published?: boolean, revisionNo?, titles? })`, `seed.templateItem(tenantId, revisionId, { sortOrder, labels? })`. `normalized_code` is stored by the application (Task 3) but seed helpers must set it too (lower-case folded code).
- `0006`: RLS and policies for the three tables; `audit_row_change()` triggers; a BEFORE UPDATE OR DELETE trigger on `template_revision` raising an exception when `OLD.published_at IS NOT NULL`, except it allows the single UPDATE that sets `published_at` on a draft; a BEFORE INSERT OR UPDATE OR DELETE trigger on `template_item` raising when its revision (`NEW`/`OLD.revision_id`) has `published_at IS NOT NULL`. No `ON DELETE CASCADE` anywhere (services delete items before the revision).

- [ ] **Step 1: Write the failing integration test `templates-schema.int.test.ts`:**
  - all three tables have RLS enabled and forced; a tenant-A session sees zero tenant-B rows by direct SQL; a cross-tenant FK insert fails;
  - second draft for one template fails; `normalized_code` duplicate in a tenant fails, the same value in another tenant succeeds; duplicate `(revision_id, sort_order)` fails; `suggest_at_km = 0` fails;
  - as `ge_app`: UPDATE of a published revision's title fails with the trigger message; DELETE of it fails; INSERT, UPDATE and DELETE of an item under it fail; updating a draft and its items works; setting `published_at` on a draft works once;
  - audit: inserting a template row writes an `audit_event` with the tenant, actor and request id from the transaction settings.
- [ ] **Step 2:** Run `rtk pnpm --filter @ge/server test:int templates-schema`. Expected: FAIL (tables missing).
- [ ] **Step 3:** Implement the schema, generate `0005`, hand-write `0006` in the style of `0004_front_desk_rls_audit.sql`; update ERD §C (draft/published rules, `normalized_code`, freeze trigger, `published_by_membership_id`).
- [ ] **Step 4:** Run the same test plus `rtk pnpm --filter @ge/server test:int rls-guard` and `pnpm --filter @ge/server exec drizzle-kit check`. Expected: PASS.
- [ ] **Step 5:** Commit `#6: add template schema with freeze trigger, RLS and audit`.

### Task 2: Template contracts

**Files:**
- Create: `packages/contracts/src/schemas/templates.ts`, `packages/contracts/src/schemas/templates.test.ts`.
- Modify: `packages/contracts/src/index.ts`.

**Interfaces:**
- Produces (zod schemas and inferred types): `TemplateCodeSchema` (trimmed, 2–40 chars, letters/digits/`-`/`_`), `TemplateItemInputSchema { sortOrder?, labelTr, labelEn, labelEs }`, `DraftContentSchema { titleTr, titleEn, titleEs, suggestAtKm: number | null, items: TemplateItemInput[] }` (all strings trimmed, up to 200 chars, may be empty in a draft; `items` up to 200; `suggestAtKm` integer 1–2,000,000 or null), `CreateTemplateRequestSchema { code, content: DraftContent }`, `UpdateDraftRequestSchema { version, content: DraftContent }`, `PublishRequestSchema { version }`, `TemplateRevisionViewSchema { id, revisionNo, titleTr/En/Es, suggestAtKm, publishedAt: string | null, version, items: TemplateItemView[] }`, `TemplateViewSchema { id, code, status, version, revisions: TemplateRevisionView[] }`, `TemplateListEntrySchema { id, code, status, latestPublished: { revisionId, revisionNo, titleTr/En/Es, suggestAtKm } | null, hasDraft: boolean }`, `PublishedTemplateSchema { templateId, code, revisionId, revisionNo, titleTr/En/Es, suggestAtKm, itemCount }`, `ArchiveRequestSchema { version }`.
- Reuses the existing error-response schema and `PermissionKey`; no catalog change (`template.manage` exists).

- [ ] **Step 1: Write failing tests** (`templates.test.ts`): `TemplateCodeSchema` accepts `YAG-BAKIM` and rejects `a`, `has space`, empty; `DraftContentSchema` rejects `suggestAtKm` of `0`, `-5`, `1.5`, `2000001`, accepts `null` and `15000`; trims labels; rejects 201 items; accepts empty titles (draft); `PublishRequestSchema` requires an integer `version`.
- [ ] **Step 2:** Run `rtk pnpm --filter @ge/contracts test templates`. Expected: FAIL.
- [ ] **Step 3:** Implement the schemas and export them; run `pnpm --filter @ge/contracts build`.
- [ ] **Step 4:** Run the contracts tests and `pnpm run typecheck`. Expected: PASS.
- [ ] **Step 5:** Commit `#6: add template contracts`.

### Task 3: Templates API

**Files:**
- Create in `apps/server/src/service-work/`: `service-work.module.ts`, `templates/templates.controller.ts`, `templates/templates.service.ts`; tests `apps/server/test/service-work/templates.int.test.ts`, `apps/server/test/service-work/helpers.ts` (tenants A/B with a Tenant Admin holding `template.manage` and a Reception user holding `visit.read`).
- Modify: `apps/server/src/app/app.module.ts` (import `ServiceWorkModule`), `apps/server/src/front-desk/history/history.writer.ts` (subject type union gains `'template'`; move `HistoryWriter` into a shared provider exported by a small `HistoryModule` if both modules need it, otherwise provide it in `ServiceWorkModule` too).

**Interfaces (under `/api/v1`, `operationId`s `listTemplates`, `createTemplate`, `getTemplate`, `updateTemplateDraft`, `createTemplateDraft`, `publishTemplateRevision`, `discardTemplateDraft`, `archiveTemplate`, `restoreTemplate`, `listPublishedTemplates`):**
- `GET /templates?status=active|archived` → `TemplateListEntry[]`; `POST /templates` (`CreateTemplateRequest`) → `201 TemplateView` (creates the template and draft revision 1; code stored as typed, `normalized_code = foldSearch(code)`; duplicates → `409 template_code_taken`); `GET /templates/:id` → `TemplateView`.
- `PATCH /templates/:id/revisions/:revisionId` (`UpdateDraftRequest`) replaces titles, threshold and the whole ordered item list of a draft (items get `sort_order` 1..n by array order); frozen → `409 revision_not_draft`; stale `version` → `409 version_conflict`.
- `POST /templates/:id/revisions` creates a draft from the latest published revision (`409 draft_exists`, `409 template_archived`); `POST /templates/:id/revisions/:revisionId/publish` (`PublishRequest`) → checks all titles and labels non-empty after trim and at least one item (`409 revision_incomplete`), sets `published_at` and `published_by_membership_id`, and writes `HistoryWriter.record(tx, actor, { subjectType: 'template', subjectId: templateId, eventCode: 'template.revision.published', eventData: { code, revisionNo } })`.
- `DELETE /templates/:id/revisions/:revisionId` discards a draft (items first, then the revision; if the template then has no revisions it is deleted too); published → `409 revision_not_draft`.
- `POST /templates/:id/archive` and `/restore` (`ArchiveRequest`) set `status`, write `template.archived` / `template.restored` timeline rows.
- `GET /templates/published` (`visit.read` or `template.manage`) → `PublishedTemplate[]` of active templates' latest published revisions, ordered by `code`.
- `TemplatesService` signatures: `list(tx, status)`, `create(tx, actor, dto)`, `get(tx, id)`, `updateDraft(tx, actor, id, revisionId, dto)`, `newDraft(tx, actor, id)`, `publish(tx, actor, id, revisionId, dto)`, `discard(tx, actor, id, revisionId)`, `archive(tx, actor, id, dto)`, `restore(tx, actor, id, dto)`, `listPublished(tx)`. Revision writes use `UPDATE … WHERE id = ? AND version = ?` and return `version_conflict`/`revision_not_draft` from the affected-row count plus a follow-up read.

- [ ] **Step 1: Write failing tests (`templates.int.test.ts`):**
  - lifecycle: create (draft rev 1, three languages), edit draft items and titles, publish, new draft from published (items copied, revision 2), second draft → `draft_exists`, publish rev 2, list shows `hasDraft` correctly, discard a draft, discard of a draft-only template removes the template;
  - frozen: PATCH, DELETE and publish-again on a published revision → `409 revision_not_draft`;
  - **concurrent publish:** two `Promise.all` publishes of one draft → one `200`, one `409`; one `published_at`; exactly one `template.revision.published` timeline row;
  - concurrent draft edits with the same `version` → one succeeds, one `409 version_conflict`;
  - publish validation: missing/whitespace Spanish title, whitespace label, zero items → `409 revision_incomplete`; draft saves incomplete content fine;
  - code uniqueness folded: `YAG-BAKIM` then `yag-bakim` and `Yağ-Bakım` → `409 template_code_taken`; the same code in tenant B succeeds;
  - archive hides from `/templates/published`, a draft cannot be created for an archived template (`409 template_archived`), restore brings it back; timeline rows for archive and restore;
  - permissions: Reception gets `403` on every write and `200` on `/templates/published`; no token `401`;
  - rollback: force an error after the business write (as slice 2's rollback test does) and assert no audit or timeline row survives.
- [ ] **Step 2:** Run `rtk pnpm --filter @ge/server test:int templates.int`. Expected: FAIL.
- [ ] **Step 3:** Implement module, controller (Zod DTOs, `@ApiOperation` ids above) and service.
- [ ] **Step 4:** Run the same suite. Expected: PASS.
- [ ] **Step 5:** Commit `#6: add templates API with draft and publish lifecycle`.

### Task 4: OpenAPI, API client and isolation suite

**Files:**
- Create: `apps/server/test/service-work/templates-isolation.int.test.ts`.
- Modify: `packages/api-client` generated output (via `pnpm api:generate`), `apps/server/test/openapi/` snapshot or assertions if present.

- [ ] **Step 1: Write the failing isolation test:** tenant A's token with tenant B's template and revision ids on every route → `404`; `/templates`, `/templates/published` and `GET /templates/:id` never include B rows; B rows unchanged after A's attempted writes; two tenants may use the same `code`; a platform token is rejected on every `/templates` route.
- [ ] **Step 2:** Run `rtk pnpm --filter @ge/server test:int templates-isolation`. Expected: FAIL only if a route leaks; otherwise record that it passes immediately (the RLS from Task 1 is the guard) and keep the test.
- [ ] **Step 3:** Run `pnpm api:generate`; the generated hooks for the ten `operationId`s exist in `packages/api-client`.
- [ ] **Step 4:** Run `pnpm api:check`, `pnpm --filter @ge/server test:int openapi` and the isolation test. Expected: PASS and "up to date".
- [ ] **Step 5:** Commit `#6: add template isolation tests and API client`.

### Task 5: Templates tab in the staff PWA

**Files:**
- Create in `apps/staff/src/team/`: `templates-tab.tsx`, `template-editor.tsx`, `use-template-error.ts`, `templates-tab.test.tsx`; i18n keys in `packages/i18n/src/locales/{tr,en,es}/common.json` under `team.tabs.templates` and a `templates` group.
- Modify: `apps/staff/src/team/team-page.tsx` (tab `templates`, permission `template.manage`), `apps/staff/src/layout/shell.tsx` (`ADMIN_PERMISSIONS` includes `template.manage` so the Team link shows for a template-only user), `apps/staff/src/team/fixtures.ts`.

**Interfaces:**
- `TemplatesTab()` (no props) lists templates with status badge and "has draft" marker, filter active/archived, "New template" opens the editor in create mode.
- `TemplateEditor({ templateId: string | null, onDone: () => void })` shows `code` (read-only after creation), TR/EN/ES title fields, threshold, an ordered item list (add, remove, move up/down) each with TR/EN/ES label inputs shown together; Save draft (`useUpdateTemplateDraft` with the draft `version`), Publish (disabled until all languages and one item are filled; opens a confirmation stating the revision becomes read-only), "New draft" on a published template, Discard draft, Archive/Restore. Published revisions render read-only. Errors map codes (`template_code_taken`, `draft_exists`, `revision_not_draft`, `revision_incomplete`, `version_conflict`, `template_archived`) to localized messages through `useTemplateError`.
- All text via `@ge/i18n`; TR/EN/ES key parity is covered by the existing i18n parity test.

- [ ] **Step 1: Write failing tests (`templates-tab.test.tsx`)** with the existing fixtures and a mocked API: the tab appears for `template.manage` and not otherwise; create flow submits the three-language content; Publish stays disabled until the Spanish title and one item exist, then confirms and calls publish; a published revision shows no inputs and offers "New draft"; a `version_conflict` response shows the localized message and keeps the typed input; archive/restore toggles; a user with only `template.manage` sees the Team nav link.
- [ ] **Step 2:** Run `rtk pnpm --filter @ge/staff test templates-tab`. Expected: FAIL.
- [ ] **Step 3:** Implement the tab, editor, i18n keys (all three languages) and navigation permission; run `pnpm --filter @ge/i18n build`.
- [ ] **Step 4:** Run `pnpm --filter @ge/staff test`, `pnpm lint`, `pnpm run typecheck`, then `pnpm --filter @ge/e2e test:visual` and compare the new tab against the prototype's admin/template styling (tokens, spacing, tab bar). Expected: PASS; any token gap goes into `e2e/tests/visual.spec.ts`.
- [ ] **Step 5:** Commit `#6: add templates tab to the staff app`.

### Task 6: End-to-end flow and documentation closure

**Files:**
- Create: `e2e/tests/templates.spec.ts`.
- Modify: `docs/PLAN.md` (slice 3a acceptance and the link to this design), `docs/FLOWS.md` (F13 status codes and the `template.manage` read exception), `docs/ERD.md` (final), `docs/WORKFLOW.md` if it lists acceptance suites, `README.md` (feature list).

- [ ] **Step 1: Write the failing e2e** (desktop only; `test.skip(({ isMobile }) => isMobile, …)` like the other specs): tenant admin created through the stack helpers signs in, changes the temporary password, opens Team → Templates, creates `E2E-SERVICE-<suffix>` with Turkish, English and Spanish titles and two items, publishes it after the confirmation, starts a new draft, edits one label, publishes revision 2, and sees both revisions with revision 1 read-only; a Reception user's Team link is absent.
- [ ] **Step 2:** Run `rtk pnpm --filter @ge/e2e test templates`. Expected: FAIL before the stack serves the routes, then fix gaps.
- [ ] **Step 3:** Update docs (acceptance now references `apps/server/test/service-work/` and `e2e/tests/templates.spec.ts`; README feature list; ERD and FLOWS match the shipped behaviour).
- [ ] **Step 4:** Run everything: `pnpm lint && pnpm run typecheck && pnpm test && pnpm --filter @ge/server test:int && pnpm --filter @ge/e2e test && pnpm --filter @ge/e2e test:visual && pnpm format:check && pnpm api:check` and `pnpm --filter @ge/server exec drizzle-kit check`. Expected: all PASS; only `proxy` publishes ports.
- [ ] **Step 5:** Commit `#6: add templates end-to-end test and close slice 3a docs`.

---

## Self-review

- **Spec coverage:** schema, freeze trigger, RLS, audit → T1; contracts and validation limits → T2; lifecycle, concurrency, archive, timeline, published list → T3; isolation and generated client → T4; Templates tab, TR/EN/ES, nav permission → T5; end-to-end and docs → T6. Non-goals (operations, suggestion logic, deleting published revisions, import) have no task, as intended.
- **Type consistency:** the Task 2 schema names are the DTOs used in Task 3 and the generated hooks in Tasks 4 and 5; `TemplateCodeSchema` backs the `normalized_code` rule of Tasks 1 and 3; `HistoryWriter.record` with `subjectType: 'template'` is defined in Task 3 and only read by the existing history views, which filter by subject.
- **Review Focus:** items 1–5 each have a named test (T4/T1, T3, T1+T3, T2+T3, T3).
- **Proportion:** six tasks against a one-page design; code is left to the signatures and test assertions above.

# Slice 3c — Visit Closure, Cancellation and Screen Parity Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans (inline, no subagents) to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A Chief or Tenant Admin can close an open visit (result summary, pickup person, pending-item reason) or cancel it (reason); afterwards it is read-only. The staff visit detail and the other staff screens are rebuilt to match `docs/pwa-prototype` in layout, with a recorded side-by-side verdict.

**Architecture:** Two new routes on the existing `front-desk/visits` area backed by one `VisitClosureService` (visit row locked `FOR UPDATE`, conditional update on `version`, pickup `visit_handover`, history event). Migration `0009` adds CHECK constraints and a lock trigger on `service_visit`. The staff visit detail becomes a header plus four tabs; a parity audit produces a difference list that Tasks 6–7 fix.

**Tech Stack:** NestJS 12 + Fastify, nestjs-zod, Drizzle ORM + PostgreSQL (Testcontainers), `@ge/contracts`, orval API client, React + TanStack Router/Query, `@ge/i18n` (tr/en/es), Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2027-01-03-slice-3c-closure-parity-design.md` (binding). Also `docs/PLAN.md`, `docs/FLOWS.md` F10, `docs/ERD.md` §A/B, and `docs/pwa-prototype/staff.js` (the design).

## Global Constraints

- Branch `codex/feature/closure-parity-10`, issue #10. Commit subject `#10: <summary>`; message ends with `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`, a blank line, then a last line `AI-claude-sonnet-5-5`. No push, PR or merge unless the user asks.
- Run shell commands through `rtk` (use `pnpm run typecheck`; `rtk pnpm typecheck` prints tsc help). Before each task-done: `pnpm lint && pnpm run typecheck && pnpm test`, plus `pnpm --filter @ge/server test:int` when the task touches the server.
- After changing `@ge/contracts` or `@ge/i18n`, run `pnpm --filter <pkg> build`. After changing routes, run `pnpm api:generate`, commit the generated files, then `pnpm api:check` must be clean.
- Close needs `visit.close`; cancel needs `visit.cancel` (`@RequirePermissions`, all keys) plus `@RequireActiveLocation()`. Check order inside the service: lock visit `FOR UPDATE` → `404` → `403 wrong_location` → `409 visit_not_open` → `409 version_conflict` → `400 pending_reason_required`.
- Close body: `version`, `resultSummary` 1–4000 trimmed, `pickupName` 1–200 trimmed, `pendingItemsReason` optional 1–2000 trimmed. Cancel body: `version`, `cancellationReason` 1–2000 trimmed. Both return `VisitDetailView`.
- `closed_at`, the delivering staff and the handover instant come from the server clock and the session; the client sends no event time. All instants UTC.
- Timeline events (`subject_type 'visit'`, `visit_id` set, visit's `location_id`): `visit.closed` (eventData `{ operations, parts, pendingItems }`) and `visit.canceled`. Add both to `EVENT_CODES` in `apps/staff/src/front-desk/history/event-label.ts` with `frontDesk.events.*` text in tr/en/es.
- Pickup handover stores only the name (no phone, no national ID).
- Prototype wording (Turkish): "← Ziyaret Listesi", "Servis Geçmişi", tabs "İşlemler / Parça & Foto / Zaman Çizelgesi / Teslim / İptal", "Teslim Ederek Kapat", "İptal Et", "Teslim Et ve Kilitle ✓", "Ziyareti İptal Et", "Bekleyen madde yok ✓"; English and Spanish equivalents are written by the executor.
- Staff sign-in is limited to 10/min/IP: e2e specs sign in once each; do not add sign-ins to existing specs.
- No secrets or personal paths in the repo. Docs change in the same task as behaviour.

## Review Focus

1. **Close and cancel racing, or repeated.** Expected: two parallel closes, or close vs cancel, give exactly one `200` and one `409` (`version_conflict` or `visit_not_open`); one timeline row, one pickup handover. Test: Task 3.
2. **Pending items hidden by voided operations.** Expected: items of a voided operation are not counted; closing with only done/not-applicable items needs no reason; a reason sent when nothing is pending is stored as `null`. Test: Task 3.
3. **A closed or canceled visit edited by API or SQL.** Expected: operation writes → `409 visit_not_open`; direct SQL update of the visit's fields fails; invalid closed/canceled rows fail the CHECKs. Test: Tasks 1 and 3.
4. **Users who lack the permission or the location.** Expected: Reception/Technician `403 { missing }`; Chief at another location `403 wrong_location`; foreign-tenant visit `404`; the UI shows a warn callout instead of the form. Tests: Tasks 3, 6.
5. **Whitespace-only text and over-long input.** Expected: `400`; UI keeps the submit disabled. Tests: Tasks 2, 6.

---

### Task 1: Visit constraints and lock trigger (migration 0009)

**Files:**
- Create: `apps/server/drizzle/0009_visit_closure.sql` (via `drizzle-kit generate --custom --name visit_closure`), `apps/server/test/db/visit-closure-schema.int.test.ts`.
- Modify: `apps/server/src/db/schema/front-desk.ts` (CHECKs declared in the table so `drizzle-kit check` stays clean), `docs/ERD.md` (visit constraints).

**Interfaces:**
- Produces CHECK `service_visit_closure_fields`: `open` ⇒ `closed_at`, `result_summary`, `cancellation_reason` all null; `closed` ⇒ `closed_at` and non-blank `result_summary` not null, `cancellation_reason` null; `canceled` ⇒ non-blank `cancellation_reason` not null, `closed_at` and `result_summary` null.
- Produces trigger `service_visit_lock BEFORE UPDATE ON service_visit` raising `visit_not_open` when `OLD.status <> 'open'` (any change to a closed or canceled visit; amendments in 3e will relax this).

- [ ] **Step 1: Write the failing test** `visit-closure-schema.int.test.ts` (as `ge_app` with tenant context, using `seed.visit`): open → closed with summary and `closed_at` succeeds; closed without summary fails; closed with a cancellation reason fails; open with `closed_at` fails; canceled without reason fails; blank-only summary fails; updating any column of an already closed or canceled visit fails with `visit_not_open`; `rls-guard` still passes.
- [ ] **Step 2:** Run `rtk pnpm --filter @ge/server test:int visit-closure-schema`. Expected: FAIL (constraints missing).
- [ ] **Step 3:** Add the CHECK to the Drizzle table, generate the migration, hand-write the trigger function and trigger in the SQL file (owner role as in `0008`).
- [ ] **Step 4:** Run the test again plus `rtk pnpm --filter @ge/server exec drizzle-kit check`. Expected: PASS, no drift.
- [ ] **Step 5:** Commit `#10: add visit closure constraints and lock trigger`.

---

### Task 2: Contracts

**Files:**
- Modify: `packages/contracts/src/schemas/visits.ts`, `packages/contracts/src/schemas/front-desk.test.ts` (or `front-desk.test.ts` at that path).

**Interfaces:**
- Produces `CloseVisitRequestSchema` / `CloseVisitRequest` and `CancelVisitRequestSchema` / `CancelVisitRequest` (fields and limits in Global Constraints; `version` uses the shared `versionSchema`; text via the existing trimmed-string helper).

- [ ] **Step 1: Write the failing tests:** close accepts a valid body, rejects blank/over-long summary and pickup name, rejects missing `version`; `pendingItemsReason` optional but rejects blank; cancel rejects blank and 2001-char reasons.
- [ ] **Step 2:** Run `rtk pnpm --filter @ge/contracts test`. Expected: FAIL.
- [ ] **Step 3:** Implement the schemas, `.meta({ id: 'CloseVisitRequest' })` / `'CancelVisitRequest'`.
- [ ] **Step 4:** Run the tests and `pnpm --filter @ge/contracts build`. Expected: PASS.
- [ ] **Step 5:** Commit `#10: add visit close and cancel contracts`.

---

### Task 3: Closure service, routes and integration tests

**Files:**
- Create: `apps/server/src/front-desk/visits/visit-closure.service.ts`, `apps/server/test/front-desk/visit-closure.int.test.ts`.
- Modify: `apps/server/src/front-desk/visits/visits.controller.ts` (routes `closeVisit`, `cancelVisit`), `apps/server/src/front-desk/front-desk.module.ts`, `apps/server/test/front-desk/helpers.ts` or `service-work/helpers.ts` (add a `chief` user with `visit.read`, `visit.close`, `visit.cancel` at the first location, and reuse `reception`, `technician`, `otherSite`), `docs/FLOWS.md` F10, `docs/PLAN.md`.

**Interfaces:**
- Consumes `HistoryWriter.record`, `VisitsService.get`, helpers `notFound`, `versionConflict`, `conflict` (`tenant-admin/common.ts`), `CloseVisitRequest`, `CancelVisitRequest`.
- Produces `VisitClosureService.close(tx, actor, visitId, body): Promise<VisitDetailView>` and `.cancel(tx, actor, visitId, body): Promise<VisitDetailView>`; routes `POST /visits/:id/close` (operationId `closeVisit`, 200) and `POST /visits/:id/cancel` (operationId `cancelVisit`, 200), errors documented as `ErrorDto` for 400/403/404/409.
- Pending count: `operation_checklist_item` rows with status `pending` whose operation has `voided_at IS NULL`, inside the locked transaction. Close without a reason while the count > 0 → `400 { code: 'pending_reason_required' }`. When the count is 0 the stored reason is `null`.

- [ ] **Step 1: Write the failing integration test** (two tenants) covering:
  - close success: status `closed`, `closedAt` set from the server, `resultSummary`, pickup handover with the chief's name as staff and no phone/ID, timeline `visit.closed` with counts, `version` incremented, audit rows exist;
  - pending items: reason required (`400 pending_reason_required`), accepted when given and stored; voided operation's pending items ignored; reason ignored (null) when nothing pending;
  - cancel success: `canceled`, reason stored, no handover, no `closedAt`, timeline `visit.canceled`;
  - repeat close/cancel/close-after-cancel → `409 visit_not_open`; stale `version` → `409 version_conflict`;
  - after closing: operation create, item update and part add → `409 visit_not_open`;
  - permissions: reception and technician `403 { missing }` on both routes; a user with only `visit.close` cannot cancel;
  - `403 wrong_location` for the other-site chief; foreign-tenant visit → `404` and no change (isolation);
  - concurrency (`Promise.all`): two closes, and a close with a cancel → exactly one `200`; one handover row and one timeline row;
  - rollback: forced failure after the visit update leaves status `open`, no handover, no history.
- [ ] **Step 2:** Run `rtk pnpm --filter @ge/server test:int visit-closure`. Expected: FAIL (routes missing, 404).
- [ ] **Step 3:** Implement `VisitClosureService` (lock `FOR UPDATE`; conditional `UPDATE ... WHERE id AND version`; insert pickup handover; `history.record`; return `VisitsService.get`) and the controller routes; wire the module.
- [ ] **Step 4:** Run the integration test and `rtk pnpm --filter @ge/server test`. Expected: PASS.
- [ ] **Step 5:** Update `docs/FLOWS.md` F10 and `docs/PLAN.md` for the delivered behaviour. Commit `#10: add visit close and cancel API`.

---

### Task 4: API client and timeline labels

**Files:**
- Modify: generated `packages/api-client` files, `apps/staff/src/front-desk/history/event-label.ts`, `packages/i18n/src/locales/{tr,en,es}/common.json` (`frontDesk.events.visit.closed`, `visit.canceled` following the existing key shape), `apps/staff/src/front-desk/visits/visits-page.test.tsx` only if its parity test needs the new codes.

**Interfaces:** Produces hooks `useCloseVisit`, `useCancelVisit` (mutation variables `{ id, data }`).

- [ ] **Step 1: Write the failing test:** add `visit.closed` and `visit.canceled` to the locale-parity expectation in `visits-page.test.tsx` (every code has text in tr/en/es).
- [ ] **Step 2:** Run `rtk pnpm --filter @ge/staff test visits-page`. Expected: FAIL (codes absent from `EVENT_CODES`/locales).
- [ ] **Step 3:** Add the codes and translations; build `@ge/i18n`; run `pnpm api:generate`.
- [ ] **Step 4:** Run the staff tests; commit the generated client; run `pnpm api:check`. Expected: PASS, "up to date".
- [ ] **Step 5:** Commit `#10: add closure API client and timeline labels`.

---

### Task 5: Parity audit (difference list)

**Files:**
- Create: `e2e/support/parity-capture.ts` (helper) and `e2e/tests/parity.spec.ts` in the visual project style; `docs/PARITY.md`.
- Modify: `e2e/playwright.visual.config.ts` if the new spec must be included; `.gitignore` only if screenshots land outside `e2e/visual-output`.

**Interfaces:** Produces `docs/PARITY.md`: a table per staff screen (login, home/shell, appointments, customers, customer detail, intake, visits list, visit detail, team) with columns *prototype*, *app*, *difference*, *fix in task* (6 or 7 or "accepted: reason"). Screenshots go to the git-ignored `e2e/visual-output/parity/`.

- [ ] **Step 1: Write the capture test:** for each screen, open the prototype page (`docs/pwa-prototype/staff.html` navigated to that view) and the running app (seeded via the API as in `operations.spec.ts`), take full-page screenshots into `visual-output/parity/<screen>-{prototype,app}.png`, and assert for each screen the presence of its key landmarks in the app (heading, primary controls). Expected landmarks come from the prototype's own text.
- [ ] **Step 2:** Run `rtk pnpm --filter @ge/e2e test:visual` against the rebuilt stack (`rtk docker compose up -d --build api proxy`). Expected: FAIL on landmarks the app lacks (this is the audit signal).
- [ ] **Step 3:** Read each screenshot pair, write the differences into `docs/PARITY.md` and assign each to Task 6 or 7 or mark it accepted with a reason. Mark failing landmark assertions as expected-until-fixed by listing them in the doc (the spec is switched to enforcing at Task 8).
- [ ] **Step 4:** Commit `#10: add parity audit and difference list`.

---

### Task 6: Visit detail — header, read-only callout, tabs

**Files:**
- Create in `apps/staff/src/front-desk/visits/`: `visit-header.tsx`, `visit-tabs.tsx`, `handover-tab.tsx` (placeholder until Task 7), `visit-detail.test.tsx`.
- Modify: `visit-detail.tsx` (compose header + tabs; work section into tabs "İşlemler" and "Parça & Foto"; timeline into "Zaman Çizelgesi"; handovers list stays in the handover tab), `packages/i18n/src/locales/*/common.json` (`frontDesk.visits.tabs.*`, `readOnly`, `history`, subtitle strings), `docs/PARITY.md` (mark fixed).

**Interfaces:**
- Consumes `useGetVisit`, `WorkSection` (`visitId`, `visitStatus`), `Timeline`, session via `useSession`.
- Produces `VisitTabs` with ids `work | parts | timeline | handover` (ARIA `tablist`/`tab`/`tabpanel`, default `work`), and `VisitHeader` showing plate · short visit id, `customer · location · km`, a status badge, a "Servis Geçmişi" button that selects the timeline tab, and the read-only callout when the visit is not open or the active location differs from the visit's.

- [ ] **Step 1: Write the failing tests** in `visit-detail.test.tsx` (harness `render-app.tsx`): header shows plate, customer, status badge; four tabs by role; default tab is operations; clicking "Zaman Çizelgesi" and the history button shows the timeline; read-only callout appears for a closed visit and for a different active location, not for an open matching visit; Parts tab shows the parts card.
- [ ] **Step 2:** Run `rtk pnpm --filter @ge/staff test visit-detail`. Expected: FAIL.
- [ ] **Step 3:** Implement the components; keep `visits-page.test.tsx` and `work-section.test.tsx` passing (adjust only their render path if a tab now hides content).
- [ ] **Step 4:** Run the staff tests and `pnpm --filter @ge/i18n build`. Expected: PASS.
- [ ] **Step 5:** Commit `#10: rebuild visit detail with header and tabs`.

---

### Task 7: Handover / Cancel tab

**Files:**
- Create: `apps/staff/src/front-desk/visits/closure/close-form.tsx`, `cancel-form.tsx`, `use-closure-error.ts`, `closure.test.tsx`.
- Modify: `handover-tab.tsx` (pill switch, permission/lock states), `visit-detail.tsx` (toast and switch to the timeline tab on success), i18n `closure` group in tr/en/es, `docs/PARITY.md`.

**Interfaces:**
- Consumes `useCloseVisit`, `useCancelVisit`, `useListOperations` (pending and part counts), `useSession`, `codeOf`.
- Produces `CloseForm({ visit, onDone })`, `CancelForm({ visit, onDone })`; `useClosureError(error)` mapping `pending_reason_required`, `visit_not_open`, `version_conflict`, `wrong_location`, `403` to localized messages.
- The tab shows the forms only when the session holds `visit.close` (close) or `visit.cancel` (cancel), the visit is `open` and the location matches; otherwise a warn callout. The pending-reason field renders only when pending items exist; the pickup name is prefilled from the drop-off handover; submit stays disabled while a required field is blank (after trim).

- [ ] **Step 1: Write the failing tests** in `closure.test.tsx`: summary callout shows counts and "Bekleyen madde yok ✓"; the reason field appears only with pending items; submit disabled until fields are filled; close posts `{ version, resultSummary, pickupName, pendingItemsReason? }` and calls back to switch tabs; cancel posts `{ version, cancellationReason }`; a user without keys sees the warn callout and no form; a closed visit shows the locked message; `pending_reason_required` and `version_conflict` show their messages and keep the form; whitespace-only input keeps submit disabled.
- [ ] **Step 2:** Run `rtk pnpm --filter @ge/staff test closure`. Expected: FAIL.
- [ ] **Step 3:** Implement forms and tab with `@ge/ui` `Button`, `TextField`; textarea styling as the existing note fields.
- [ ] **Step 4:** Run staff tests, lint, typecheck. Expected: PASS.
- [ ] **Step 5:** Commit `#10: add visit close and cancel forms`.

---

### Task 8: Remaining screen differences

**Files:** the staff files named in `docs/PARITY.md` rows assigned to this task (list, home, intake, customers, appointments, team, shell/navigation); their unit tests; i18n strings; `docs/PARITY.md`.

**Interfaces:** Consumes the difference list from Task 5; no new public interfaces. Every row is either fixed or marked "accepted: <reason>".

- [ ] **Step 1: Write the failing tests** for each fixed difference that changes structure or wording (headings, controls, tab or card layout), one test per screen, asserting the prototype-derived landmark.
- [ ] **Step 2:** Run `rtk pnpm --filter @ge/staff test`. Expected: the new tests FAIL.
- [ ] **Step 3:** Fix the screens row by row; keep existing tests green and update only assertions that encoded the old layout.
- [ ] **Step 4:** Switch `parity.spec.ts` landmark assertions to enforcing; rerun `rtk pnpm --filter @ge/e2e test:visual` against the rebuilt stack, re-read screenshot pairs, and write the final verdict per screen into `docs/PARITY.md`. Expected: PASS and every row fixed or accepted.
- [ ] **Step 5:** Commit `#10: align staff screens with the prototype`.

---

### Task 9: End-to-end, docs and full checks

**Files:**
- Create: `e2e/tests/closure.spec.ts`.
- Modify: `docs/PLAN.md` (3c paragraph; slices 3d media and 3e amendments follow), `docs/WORKFLOW.md` (parity check procedure, `closure.spec.ts`, `parity.spec.ts`), `README.md`, `docs/ERD.md` if not complete.

- [ ] **Step 1: Write the failing e2e** (`closure.spec.ts`; pattern of `operations.spec.ts`: provision a tenant, one Tenant Admin sign-in, seed via API): open two visits, one with a pending checklist item; through the UI close the first (reason required first, then success; lands on the timeline; "Teslim edildi" style event label visible; operations section read-only) and cancel the second; the visits list shows both statuses.
- [ ] **Step 2:** Run `rtk docker compose up -d --build api proxy`, then `rtk pnpm --filter @ge/e2e exec playwright test closure`. Expected: FAIL before the stack contains the build; PASS after.
- [ ] **Step 3:** Update docs listed above.
- [ ] **Step 4: Run every check:** `pnpm lint`, `pnpm run typecheck`, `pnpm test`, `pnpm --filter @ge/server test:int`, `pnpm --filter @ge/e2e exec playwright test` (full suite), `pnpm --filter @ge/e2e test:visual`, `pnpm format:check`, `pnpm api:check`, `pnpm --filter @ge/server exec drizzle-kit check`; confirm only the proxy publishes ports. Expected: all green (full e2e stays under the sign-in rate limit; if it trips, merge sign-ins, do not raise the limit).
- [ ] **Step 5:** Clean `e2e/test-results` and `e2e/visual-output`. Commit `#10: add closure end-to-end test and close slice 3c docs`.

---

## Self-review notes

- Spec coverage: close/cancel API (T3), constraints and trigger (T1), contracts (T2), event labels (T4), parity list/fix/verdict (T5, T6, T8), tabs/header/callout (T6), forms (T7), stronger visual check (T5, T8), docs (T3, T9), e2e (T9).
- Names used across tasks: `CloseVisitRequest`, `CancelVisitRequest`, `VisitClosureService`, `closeVisit`/`cancelVisit`, `useCloseVisit`/`useCancelVisit`, tab ids `work|parts|timeline|handover`.

# Slice 3e — Amendments and audit view Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Permission-only policy enforced by tests, universal access-denial and audit coverage, reasoned amendments of closed visits and delivered vehicles, and a Tenant-permission-gated audit view.

**Architecture:** A Part 0 hardening layer (route coverage, role-name scan, permission matrix, `access.denied` logging, audit coverage matrix) lands first so the new routes are born under it. Amendments update the current row in place; a narrow, transaction-flagged exception in the visit lock trigger permits it, `record_amendment` keeps before/after, and history plus audit rows commit in the same transaction. The audit view reads `audit_event` through a keyset-paginated route and writes `audit.view` once per opening.

**Tech Stack:** NestJS 12 (Fastify), Drizzle (migration `0011_amendments`), Zod 4 contracts, orval client, React staff PWA (TanStack Query/Router, `@ge/ui`, `@ge/i18n`), Vitest, Testcontainers, Playwright.

**Spec:** `docs/superpowers/specs/2027-01-05-slice-3e-amendments-audit-design.md`

## Global Constraints

- Authorization is by permission key only. Never compare a role name, never read `protectedAdmin` for access decisions (it stays only in the lockout files named in the spec).
- All instants UTC; API timestamps ISO with `Z`; the server clock sets `occurred_at`.
- Amendable visit fields: `resultSummary`, `odometerKm` / `odometerUnavailableReason` (exactly one set after the change), `pendingItemsReason`. Amendable vehicle fields: `plate`, `vin`, `make`, `model`, `year`. Reason is trimmed, 1–500 characters. Visit snapshots (`plate_snapshot`, `customer_name_snapshot`) are never rewritten.
- A business mutation, its timeline row and its audit rows commit or roll back together. `access.denied` is written in a separate transaction so it survives the rollback.
- No secrets or national ID in audit JSON. Docs and code in English; UI strings in TR/EN/ES (`@ge/i18n`).
- Shell commands via `rtk`; `pnpm --filter @ge/contracts build` and `pnpm --filter @ge/i18n build` after changing them; `pnpm api:generate` then stage generated files before `pnpm api:check`.
- Git flow: issue first, branch `codex/feature/amendments-audit-16`, commits `#16: <summary>` ending with the Co-Authored-By line, a blank line and `AI-claude-sonnet-5-5`. No push, PR or merge without explicit user approval.

## Review Focus

- A user holding `visit.amend_closed` but assigned to another location amends a visit → `403 wrong_location`, `access.denied` written, nothing changed.
- Two amendments racing on the same version → one `200`, one `409 version_conflict`; exactly one amendment row.
- An ordinary `UPDATE` on a closed visit without the flag, or with the flag but touching `status` / `closed_at` / `customer_id` → rejected by the database trigger.
- Amendment that sets `odometerKm` on a visit that had `odometerUnavailableReason` → the reason is cleared, still exactly one set; both set or both null → `400`.
- Audit list paging with equal `occurred_at` values → keyset cursor uses `(occurred_at, id)`, no duplicates or gaps; opening page 2 writes no second `audit.view`.
- Amending a vehicle to a plate/VIN already used (VIN) → `409 vin_taken`, no amendment row.
- A role granted `audit.read` later (no re-login) sees the Audit nav item and the data on the next request.

---

### Task 1: Route coverage and role-name guard tests

**Files:**
- Create: `apps/server/src/auth/staff/route-coverage.test.ts`
- Create: `apps/server/src/auth/staff/no-role-names.test.ts`

**Interfaces:**
- Consumes: metadata keys `PERMISSIONS_KEY`, `PUBLIC_KEY`, `PLATFORM_ROUTE_KEY` from `permissions.decorator.ts`; `AppModule`.
- Produces: two static tests that fail on a route without a permission/public/platform marker and on role-name or `protectedAdmin` use outside the allowed files. (The markers `@Public()` and `@PlatformRoute()` already exist; no new decorator is needed.)

- [ ] **Step 1: Write `route-coverage.test.ts`.** Boot the Nest module graph without listening (use the existing test harness `apps/server/test/support/app.ts` style if a DB is required; otherwise scan with `DiscoveryService`/`Reflector` over `AppModule` controllers). For every handler assert one of: permissions metadata (method or class), `PUBLIC_KEY`, `PLATFORM_ROUTE_KEY`, or the explicit allowlist `AUTHENTICATED_ONLY = ['GET /auth/me', …]` for session routes that need a token but no permission (list them in the test with a one-line reason each). Test name: `every route declares how it is authorized`.
- [ ] **Step 2: Run it.** `rtk pnpm --filter @ge/server exec vitest run src/auth/staff/route-coverage.test.ts`. Expected: FAIL listing any undeclared route (the review found auth and platform controllers with mixed markers); fix the list or add the missing decorator until the only failures are real gaps, then fix those gaps.
- [ ] **Step 3: Write `no-role-names.test.ts`.** Read every `*.ts`/`*.tsx` under `apps/server/src` and `apps/staff/src` (excluding `*.test.*`, `permissions-catalog.ts`, fixtures); fail on string literals `'Tenant Admin'`, `'Chief'`, `'Reception'`, `'Technician'`, and on `protectedAdmin` / `protected_admin` outside the allowlist `['tenant-admin/admin-guard.service.ts','tenant-admin/roles/roles.service.ts','platform/tenants/tenants.service.ts','db/schema/identity.ts','db/schema/permissions-catalog.ts','team/role-form.tsx','team/roles-tab.tsx']` plus generated/contract files. Test name: `authorization never reads role names`.
- [ ] **Step 4: Run both.** Expected: PASS.
- [ ] **Step 5: Commit** `#16: enforce permission-only authorization with static tests`.

### Task 2: `access.denied` logging and the permission matrix

**Files:**
- Create: `apps/server/src/auth/staff/access-denied.filter.ts` (global exception filter)
- Modify: `apps/server/src/app/app.module.ts` (register as `APP_FILTER`), `apps/server/src/audit/audit.module.ts` if the writer needs exporting
- Test: `apps/server/test/tenant-admin/permission-matrix.int.test.ts`, `apps/server/test/tenant-admin/access-denied.int.test.ts`

**Interfaces:**
- Consumes: `AuditWriter.write(tx, AuditEntry)`, `TxRunner.tenant({tenantId,userId,requestId}, fn)`, `req.staff.auth.claims` (`tid`, `mid`, `lid`), request ID helper `requestIdOf`.
- Produces: audit action `access.denied` with `afterData = { code, missing?, method, route }` (never bodies), `subjectType` null, actor user id, tenant id, location id when the token has one.

- [ ] **Step 1: Write failing tests.** `access-denied.int.test.ts`: a user without `visit.close` posts `/visits/:id/close` → `403 forbidden`, and one `audit_event` row with action `access.denied`, `after_data.missing = ['visit.close']`, correct actor and tenant exists; same for `location_not_assigned` and `wrong_location`; a `409 visit_not_open` writes no `access.denied`; a request with no token (`401`) writes none. `permission-matrix.int.test.ts`: table of `[permissionKey, method, path, body-builder]` for one representative route per permission; for each, a role holding only that key is not `403`, a role lacking it is `403`; granting the key to a custom role via `PATCH /tenant/roles/:id` makes the next call succeed without re-login.
- [ ] **Step 2: Run, expect FAIL** (no filter yet): `rtk pnpm --filter @ge/server test:int -- access-denied permission-matrix`.
- [ ] **Step 3: Implement `AccessDeniedFilter`** (`@Catch(ForbiddenException)`, delegates to the default response handling) that, for responses with body code `forbidden`, `location_not_assigned` or `wrong_location` and a request carrying `req.staff.auth.claims.tid`, writes the audit row in a new `txRunner.tenant` transaction; failure to write must not change the HTTP response (log and continue).
- [ ] **Step 4: Run, expect PASS.** Then `rtk pnpm --filter @ge/server test` for unit tests.
- [ ] **Step 5: Commit** `#16: log denied access and prove the permission matrix`.

### Task 3: Migration, schema and lock exception

**Files:**
- Create: `apps/server/drizzle/0011_amendments.sql` (via `drizzle-kit generate`, then hand-edit for trigger and RLS), `apps/server/src/db/schema/amendments.ts`
- Modify: `apps/server/src/db/schema/index.ts`
- Test: `apps/server/test/db/amendments-schema.int.test.ts`

**Interfaces:**
- Produces: table `recordAmendment` (`id`, `tenantId`, `visitId` nullable, `vehicleId` nullable, `beforeData jsonb not null`, `afterData jsonb not null`, `reason text not null`, `actorUserId`, `occurredAt`) with CHECK exactly one of visit/vehicle, CHECK `btrim(reason) <> ''`, composite FKs `(tenant_id, visit_id)` / `(tenant_id, vehicle_id)`, RLS `tenant_isolation` + `platform_all`, `REVOKE UPDATE, DELETE` from `ge_app, ge_platform`, trigger `record_amendment_audit` using `audit_row_change()`; index `audit_event_subject_idx` on `(tenant_id, subject_type, subject_id, occurred_at)`; replaced function `reject_update_when_visit_not_open()`.
- Lock rule in SQL: `OLD.status = 'open'` → allow. Else allow only when `OLD.status = 'closed'` and `current_setting('app.amendment', true) = 'on'` and `to_jsonb(NEW) - '{result_summary,odometer_km,odometer_unavailable_reason,pending_items_reason,version,updated_at}'::text[] = to_jsonb(OLD) - same`; otherwise raise `visit_not_open` as today.

- [ ] **Step 1: Write failing DB tests:** update of a closed visit fails without the flag; fails with the flag when `status`, `closed_at`, `customer_id` or `plate_snapshot` change; succeeds with the flag when only amendable columns change; canceled visit never amendable; `record_amendment` insert needs exactly one subject and a non-blank reason; app role cannot UPDATE/DELETE; RLS hides other tenants; an audit row is written for an insert.
- [ ] **Step 2: Run, expect FAIL** (`rtk pnpm --filter @ge/server test:int -- amendments-schema`).
- [ ] **Step 3: Generate and edit the migration; add the schema file.** Run `rtk pnpm --filter @ge/server exec drizzle-kit generate --name amendments`, edit the SQL, then `drizzle-kit check`.
- [ ] **Step 4: Run, expect PASS**; run the existing `visit-closure` and `operations-schema` DB tests to prove the old lock still holds.
- [ ] **Step 5: Commit** `#16: add record_amendment and the amendment lock exception`.

### Task 4: Contracts and the vehicle amendment route

**Files:**
- Modify: `packages/contracts/src/schemas/front-desk.ts` (or the vehicles schema file; follow existing location), `packages/contracts/src/index.ts`
- Create: `apps/server/src/front-desk/amendments/amendments.module.ts`, `vehicle-amendments.service.ts`, `amendments.controller.ts`
- Modify: `apps/server/src/front-desk/front-desk.module.ts`
- Test: `apps/server/test/front-desk/vehicle-amendments.int.test.ts`, `packages/contracts/src/schemas/amendments.test.ts`

**Interfaces:**
- Produces (contracts): `AmendVehicleRequest = { version: int, reason: string (trim 1..500), plate?, vin?, make?, model?, year? }` reusing the field schemas of `UpdateVehicleRequest`, at least one amendable field; `VehicleAmended` event data `{ fields: string[], before, after, reason }`.
- Produces (server): `POST /vehicles/:id/amendments` → `200 VehicleView`, `@RequirePermissions('vehicle.amend_delivered')`, operationId `amendVehicle`. `VehicleAmendmentsService.amend(tx: Tx, actor: Actor, id: string, body: AmendVehicleRequest): Promise<VehicleView>`.
- Behaviour: load vehicle (404 other tenant), `409 version_conflict`, `409 vehicle_not_delivered` when no closed visit, `400 no_change` when every field equals the current value, `409 vin_taken` on unique violation; update vehicle (normalised plate and `search_text` recomputed as in `VehiclesService.update`), insert `record_amendment` (before/after contain only changed fields), `HistoryWriter.record` with `subjectType 'vehicle'`, `eventCode 'vehicle.amended'`.

- [ ] **Step 1: Write failing contract and integration tests:** happy path (plate corrected; amendment row, history event and audit rows exist with one shared request ID); old plate in `before_data`; per-visit `plate_snapshot` unchanged; `vehicle_not_delivered`; `no_change`; `vin_taken`; stale version; missing permission → `403` with `access.denied`; Chief role granted the permission succeeds; other tenant `404`; forced failure after the update (inject a throwing history writer) leaves no amendment, history or vehicle change.
- [ ] **Step 2: Run, expect FAIL.**
- [ ] **Step 3: Implement** contracts (build `@ge/contracts`), service, controller, module wiring.
- [ ] **Step 4: Run, expect PASS**; `rtk pnpm --filter @ge/server test:int -- vehicle-amendments vehicles`.
- [ ] **Step 5: Commit** `#16: amend delivered vehicles with a reason`.

### Task 5: Visit amendment route

**Files:**
- Create: `apps/server/src/front-desk/amendments/visit-amendments.service.ts`
- Modify: `amendments.controller.ts`, `amendments.module.ts`, contracts (`AmendVisitRequest`)
- Test: `apps/server/test/front-desk/visit-amendments.int.test.ts`

**Interfaces:**
- Produces: `AmendVisitRequest = { version: int, reason: string (trim 1..500), resultSummary?: string (non-blank), odometerKm?: int ≥ 0, odometerUnavailableReason?: string (non-blank), pendingItemsReason?: string | null }`, at least one field; `POST /visits/:id/amendments` → `200 VisitDetailView`, `@RequirePermissions('visit.amend_closed')` + `@RequireActiveLocation()`, operationId `amendVisit`. `VisitAmendmentsService.amend(tx: Tx, actor: Actor, id: string, body: AmendVisitRequest): Promise<VisitDetailView>`. History `eventCode 'visit.amended'` (subject visit, `visitId` set).
- Behaviour: lock the row (`for update`), 404 → `403 wrong_location` → `409 visit_not_closed` (open or canceled) → `409 version_conflict` → `400 no_change`/odometer rule; `select set_config('app.amendment','on',true)` just before the update; setting `odometerKm` clears the unavailable reason and vice versa; both given → `400`.

- [ ] **Step 1: Write failing tests** for: happy path (summary and odometer amended; before/after stored; timeline shows `visit.amended`; audit rows share the request ID); odometer swap rule; `visit_not_closed` for open and canceled; `wrong_location` + `access.denied`; stale version; two parallel amendments (one `200`, one `409`, one amendment row); ordinary visit routes still reject a closed visit; atomic rollback with a throwing history writer; Chief granted `visit.amend_closed` succeeds.
- [ ] **Step 2: Run, expect FAIL.**
- [ ] **Step 3: Implement** service and controller route.
- [ ] **Step 4: Run, expect PASS**; also `visit-closure` and `operations` suites.
- [ ] **Step 5: Commit** `#16: amend closed visits with a reason`.

### Task 6: Audit list and detail routes

**Files:**
- Create: `apps/server/src/audit/audit-view.controller.ts`, `audit-view.service.ts`; modify `audit.module.ts`
- Modify: contracts (`AuditEventView`, `AuditListQuery`, `AuditListResponse`)
- Test: `apps/server/test/tenant-admin/audit-view.int.test.ts`

**Interfaces:**
- Produces: `GET /audit` (`@RequirePermissions('audit.read')`, operationId `listAudit`) with query `from?`, `to?` (UTC ISO), `actorId?`, `action?` (exact or trailing `*`), `subjectType?`, `subjectId?`, `locationId?`, `cursor?`, `limit?` (default 50, max 200) → `{ items: AuditEventView[], nextCursor: string | null }`; `GET /audit/:id` → `AuditEventView`, operationId `getAuditEvent`. `AuditEventView = { id, occurredAt, action, actorUserId, actorName, locationId, subjectType, subjectId, before, after, reason, requestId }`. Order `(occurred_at desc, id desc)`; cursor is the opaque base64url of that pair. A request without `cursor` writes `audit.view` (`after_data` = applied filters) in the same request transaction.

- [ ] **Step 1: Write failing tests:** each filter; exclusive upper bound on `to`; prefix `action=visit.*`; pagination across equal timestamps without duplicates/gaps; `audit.view` written once for page 1 and not for page 2; `403` + `access.denied` without the permission; another tenant's events never listed and `GET /audit/:id` of theirs `404`; national ID never appears in any returned JSON; `limit=201` → `400`.
- [ ] **Step 2: Run, expect FAIL.**
- [ ] **Step 3: Implement** service (Drizzle query with `left join app_user` for the name) and controller.
- [ ] **Step 4: Run, expect PASS**; `rtk pnpm api:generate`, `git add` generated files, `rtk pnpm api:check`.
- [ ] **Step 5: Commit** `#16: add the tenant audit list and detail`.

### Task 7: Audit coverage matrix

**Files:**
- Create: `apps/server/test/tenant-admin/audit-coverage.int.test.ts`

**Interfaces:**
- Consumes: the seeded two-tenant helpers and the route list from Task 1.
- Produces: one table-driven test that for every mutating staff route (`POST|PUT|PATCH|DELETE`) performs a successful call and asserts at least one `audit_event` row with the actor's user id and the request ID, and, for a forced failure, none; platform routes (tenant provisioning, platform login) and `auth.*` routes assert their explicit audit actions. Fails when a new mutating route is not in the table (compares against the Task 1 route list).

- [ ] **Step 1: Write the test** with the table and the "route missing from the table" guard.
- [ ] **Step 2: Run** `rtk pnpm --filter @ge/server test:int -- audit-coverage`. Expected: FAIL for any route that writes without an audit row; fix the gap (add `AuditWriter.write` or a trigger) — each fix gets its own assertion in the table.
- [ ] **Step 3: Run until PASS; full server integration suite green.**
- [ ] **Step 4: Commit** `#16: prove every mutation is audited`.

### Task 8: Staff PWA — amend forms and timeline events

**Files:**
- Create: `apps/staff/src/front-desk/amendments/amend-visit-form.tsx`, `amend-vehicle-form.tsx`, `use-amendment-error.ts`
- Modify: visit detail (closed-visit header actions), vehicle card, history/timeline renderers (`visit.amended`, `vehicle.amended`), `packages/i18n` (`amendments` group in tr/en/es)
- Test: `apps/staff/src/front-desk/amendments/amendments.test.tsx`

**Interfaces:**
- Consumes: generated hooks `useAmendVisit`, `useAmendVehicle`, `getGetVisitQueryKey`, vehicle query keys, `useAccess().can(...)`, `useGetCustomerHistory`/vehicle history keys.
- Produces: an "Amend" action visible only with `visit.amend_closed` (and an active location for visits) on a closed visit, or `vehicle.amend_delivered` on a vehicle that has a closed visit; a form with current value, new value, required reason and confirm; on success invalidates the visit detail and history queries; error codes map to localized messages (`version_conflict`, `vin_taken`, `wrong_location`, `no_change`, `visit_not_closed`, `vehicle_not_delivered`).

- [ ] **Step 1: Write failing tests:** action hidden without the permission and on open/canceled visits; form requires a reason; submits only changed fields; shows old and new values; success refreshes the timeline showing the amended event; each error code shows its message; a user with a custom permission set (not named Tenant Admin) sees the action.
- [ ] **Step 2: Run, expect FAIL**; **Step 3: implement**, build `@ge/i18n`; **Step 4: PASS** with `rtk pnpm --filter @ge/staff test`, `pnpm lint`, `pnpm run typecheck`.
- [ ] **Step 5: Commit** `#16: add amend forms and amended timeline events`.

### Task 9: Staff PWA — Audit screen and navigation

**Files:**
- Create: `apps/staff/src/audit/audit-page.tsx`, `audit-filters.tsx`, `audit-detail.tsx`, route file following `apps/staff/src/routes` conventions
- Modify: `apps/staff/src/layout/shell.tsx` (nav item shown with `audit.read`, icon `≡`, both sidebar and bottom nav), i18n, `apps/staff/src/layout/sidebar.test.tsx`
- Test: `apps/staff/src/audit/audit-page.test.tsx`

**Interfaces:**
- Consumes: `useListAudit` (infinite/keyset), `useGetAuditEvent`; `useWideScreen`.
- Produces: prototype "Denetim İzi" layout — list left, detail right on wide screens; list then detail view on narrow screens; filters for time range (device-local converted to UTC), actor, action, record; "load more" via `nextCursor`; permission callout without `audit.read`; times shown in device-local time.

- [ ] **Step 1: Write failing tests:** nav item only with `audit.read` at both widths; filters send the right UTC query; detail shows before/after, reason, request ID, actor; load more appends; no-permission callout; sidebar test with a custom role.
- [ ] **Step 2–4: Run RED, implement, run GREEN** (`rtk pnpm --filter @ge/staff test`, lint, typecheck, `format:check`).
- [ ] **Step 5: Commit** `#16: add the audit screen`.

### Task 10: End-to-end, parity and docs

**Files:**
- Modify: `e2e/tests/operations.spec.ts` or create `e2e/tests/amendments.spec.ts`, `e2e/support/parity-capture.ts` (screens `audit`, `visit-amend`), `docs/PARITY.md`, `docs/PLAN.md`, `docs/FLOWS.md` (F12, F15), `docs/ERD.md`, `docs/WORKFLOW.md`, `docs/superpowers/specs/2027-01-05-slice-3e-amendments-audit-design.md` (status line)

- [ ] **Step 1: Write the e2e flow:** as Tenant Admin amend the plate of a delivered vehicle and the odometer of a closed visit; open Audit and see old/new values and the reason; as a Chief-like user without the permission see no Amend action and no Audit item; grant `visit.amend_closed` and `audit.read` in Team → Roles; the actions and the Audit item appear without re-login (sign-in is rate limited: reuse one sign-in per user, wait ~70 s between runs).
- [ ] **Step 2: Update docs:** PLAN (3e paragraph, acceptance wording, the permission-only and universal-logging rule), FLOWS (F12 fields and endpoints, F15 filters, `audit.view`, `access.denied`), ERD (constraints, index, event codes), WORKFLOW test row, PARITY rows with desktop and phone verdicts after viewing both screenshots.
- [ ] **Step 3: Run the closing checks:** `rtk pnpm lint`, `rtk pnpm run typecheck`, `rtk pnpm test`, `rtk pnpm --filter @ge/server test:int`, `docker compose up -d --build api proxy`, `rtk pnpm --filter @ge/e2e exec playwright test`, `rtk pnpm --filter @ge/e2e test:visual`, `rtk pnpm format:check`, `rtk pnpm api:check`, `rtk pnpm --filter @ge/server exec drizzle-kit check`. Expected: all green.
- [ ] **Step 4: Commit** `#16: cover amendments and audit end to end and update docs`.
- [ ] **Step 5: Final whole-branch review** (self-review; no subagent tool), ledger the rulings, clean `e2e/test-results` and `e2e/visual-output`. Do not push without the user's approval.

## Plan notes (rulings against the spec)

- Ruling: the amend routes return the updated record only (`VisitDetailView` / `VehicleView`), not a combined `{record, amendment}`; the amendment itself is visible in the timeline and the audit view. Costs one extra read if a client ever needs the amendment id right away.
- Ruling: the spec said to add `@PublicRoute()` and `@PlatformRoute()` markers; they already exist as `Public` and `PlatformRoute`, so Task 1 only adds tests and an allowlist for authenticated-only session routes.

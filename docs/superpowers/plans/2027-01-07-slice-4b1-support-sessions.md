# Slice 4b-1 — Platform support sessions Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A platform admin opens a time-boxed, reasoned support session for one tenant and reads a fixed set of tenant resources read-only, with every start, end, read and denial audited.

**Architecture:** New `platform/support/` module in `apps/server`: a lifecycle service/controller plus a read gate (`SupportReadService.read`) that runs each read in one platform transaction: load and check the session, write the `support.read` audit row, `SET LOCAL transaction_read_only = on`, then call the existing tenant read services with a synthesized `Actor`. Admin PWA gets `/admin/support` screens built on the generated api-client.

**Tech Stack:** NestJS 12/Fastify, Drizzle, Zod contracts (`@ge/contracts`), orval client (`@ge/api-client`), React 19 + TanStack Router/Query, i18next (`@ge/i18n`), Vitest 5, Testcontainers, Playwright.

**Spec:** `docs/superpowers/specs/2027-01-07-slice-4b1-support-sessions-design.md`

## Global Constraints

- Authorization: platform routes use `@PlatformRoute()`; never branch on a role name; platform identity is never a tenant role.
- Every actor and outcome is audited: `support.session.started`, `support.session.ended`, `support.read`, `support.read.denied`.
- If the `support.read` audit write fails, the read fails.
- Session: `reason` 10–500 chars; `durationMinutes` 5–240, default 60; at most 3 active sessions per admin (`409 too_many_sessions`); no extension. Active = `ended_at is null and expires_at > now()` (database clock).
- Ended, expired, unknown-on-read or foreign session on read routes → `403 support_session_inactive`, identical body. Unknown/foreign id on lifecycle routes (`end`) → `404 not_found`.
- Read routes are `GET` only, metadata only (no media bytes), UTC instants.
- Staff tokens get `401` on every support route.
- No new tables. Migration is `0013`. English docs/code; UI strings TR/EN/ES.
- Never push, open a PR or merge without explicit user approval.

## Review Focus

- Denied read must still persist its `support.read.denied` row although the request fails (the transaction must not roll the audit row back) — tested in Task 3.
- A session of tenant A must never return tenant B rows, even though `ge_platform` sees all tenants — tested in Task 3.
- A write attempted after the audit write inside a read transaction fails — tested in Task 3.
- Clock edge: a session whose `expires_at` passes between two reads denies the second — tested in Task 2 (state fn) and Task 3.
- Ending an already-ended session is a no-op returning the same body and writing no second audit row — tested in Task 2.

---

### Task 1: Migration, audit writer support-session id, session-state function

**Files:**
- Create: `apps/server/drizzle/0013_support_session_constraints.sql` (via `pnpm --filter @ge/server exec drizzle-kit generate` after editing schema; add the CHECK by hand if not generated)
- Modify: `apps/server/src/db/schema/identity.ts` (`supportSession`: add check and index), `apps/server/src/audit/audit.writer.ts`
- Create: `apps/server/src/platform/support/session-state.ts`, `apps/server/src/platform/support/session-state.test.ts`
- Test: `apps/server/test/db/support-session-schema.int.test.ts`

**Interfaces:**
- Produces: `AuditEntry.supportSessionId?: string | null` (written to `audit_event.support_session_id`); `type SessionState = 'active' | 'ended' | 'expired'`; `sessionState(row: { endedAt: Date | null; expiresAt: Date }, now: Date): SessionState` (ended wins over expired).

- [ ] **Step 1: Write failing unit test** `session-state.test.ts`: `sessionState({endedAt:null, expiresAt: future}, now)` → `'active'`; expiresAt === now → `'expired'`; endedAt set and expiresAt future → `'ended'`; endedAt set and expiresAt past → `'ended'`.
- [ ] **Step 2: Write failing integration test** `support-session-schema.int.test.ts`: inserting a `support_session` with `ended_at < created_at` violates the CHECK; `AuditWriter.write` with `supportSessionId` stores it in `audit_event.support_session_id`; `explain` of `select … where platform_user_id=$1 order by created_at desc` can use the new index (just assert the index `support_session_platform_user_idx` exists in `pg_indexes`).
- [ ] **Step 3: Run both; expected FAIL** (`pnpm --filter @ge/server exec vitest run src/platform/support/session-state.test.ts`; `pnpm exec vitest run -c vitest.int.config.ts test/db/support-session-schema.int.test.ts` in `apps/server`).
- [ ] **Step 4: Implement** `sessionState`; add `supportSessionId` to `AuditEntry` and the insert (`supportSessionId: entry.supportSessionId ?? null`); schema: `check('support_session_end_after_start', sql\`ended_at is null or ended_at >= created_at\`)` and `index('support_session_platform_user_idx').on(t.platformUserId, t.createdAt.desc())`; generate migration 0013. Skip the partial active index unless `EXPLAIN` on the active-count query shows a need; record the choice in the migration comment.
- [ ] **Step 5: Run both tests, `pnpm exec drizzle-kit check` in `apps/server`; expected PASS.**
- [ ] **Step 6: Commit** `#20: add support session constraints and audit session id`.

### Task 2: Contracts and session lifecycle API

**Files:**
- Create: `packages/contracts/src/schemas/support.ts`, `packages/contracts/src/schemas/support.test.ts`, `apps/server/src/platform/support/support-sessions.service.ts`, `apps/server/src/platform/support/support-sessions.controller.ts`, `apps/server/test/platform/support-sessions.int.test.ts`
- Modify: `packages/contracts/src/index.ts` (export), `apps/server/src/platform/platform.module.ts`, `apps/server/test/tenant-admin/audit-coverage.int.test.ts`

**Interfaces:**
- Consumes: `sessionState`, `AuditWriter` with `supportSessionId` (Task 1), `TxRunner.platform`.
- Produces (contracts): `StartSupportSessionRequestSchema {tenantId: uuid, reason: string trim 10–500, durationMinutes: int 5–240 default 60}`; `SupportSessionSchema {id, tenantId, tenantName, reason, createdAt, expiresAt, endedAt: string|null, state: 'active'|'ended'|'expired'}` (ISO UTC strings). Meta ids `StartSupportSessionRequest`, `SupportSession`.
- Produces (server): `SupportSessionsService.start(requestId, adminId, body): Promise<SupportSession>`, `.list(requestId, adminId): Promise<SupportSession[]>`, `.end(requestId, adminId, id): Promise<SupportSession>`; operation ids `startSupportSession`, `listSupportSessions`, `endSupportSession`; routes under `platform/support/sessions`.

- [ ] **Step 1: Write failing contract tests**: reason of 9 chars rejected, 10 accepted, 501 rejected; duration 4/241 rejected, omitted → 60; non-uuid tenant rejected.
- [ ] **Step 2: Write failing integration tests** (`platformSignIn` from `test/platform/helpers.ts`, tenants via provisioning route or `seedTenant`): start returns 201 with `state:'active'` and `expiresAt` ≈ now+duration, writes one `support.session.started` audit row (tenant id, actor, `support_session_id`, reason); unknown tenant → 404 `not_found`; 4th active session → 409 `too_many_sessions`; list shows only the caller's sessions newest first, an expired session (set `expires_at` in the past through `t.seed.query`) listed as `expired`, ended as `ended`; `end` sets `ended_at`, audits `support.session.ended` once; second `end` returns 200 with the same body and no second audit row; another admin ending it → 404; staff token on all three routes → 401; the tenant's own `GET /audit` (existing staff audit view with a seeded Tenant Admin) lists the `support.session.started` row.
- [ ] **Step 3: Run; expected FAIL** (404 routes missing).
- [ ] **Step 4: Implement** schemas + service + controller (`@PlatformRoute()`, `@ApiTags('platform-support')`, DTO classes via `createZodDto`, responses typed like `TenantsController`). `start` checks tenant exists, counts active sessions with `for update` on the admin's `platform_admin` row to serialize the limit, inserts, audits. `end` is a conditional update (`where id=$1 and platform_user_id=$2`), 404 when not owned. Register in `PlatformModule`. Add the three routes to `COVERAGE` (`POST /platform/support/sessions`: action `support.session.started`; `POST /platform/support/sessions/:id/end`: action `support.session.ended`), and extend the platform driver test there so each action is driven; update the `support_session` table note on line ~74 of that file.
- [ ] **Step 5: Run contracts test, the new integration file and `audit-coverage.int.test.ts`; expected PASS.**
- [ ] **Step 6: Commit** `#20: add support session lifecycle API`.

### Task 3: Audited read-only support reads

**Files:**
- Create: `apps/server/src/platform/support/support-read.service.ts`, `apps/server/src/platform/support/support-read.service.test.ts`, `apps/server/src/platform/support/support-reads.controller.ts`, `apps/server/test/platform/support-reads.int.test.ts`
- Modify: `apps/server/src/platform/platform.module.ts` (import the modules exporting `VisitsService`, `LocationsService`, `UsersService`, `AuditViewService`, or provide them; follow how the staff modules export them), `apps/server/test/tenant-admin/audit-coverage.int.test.ts` (GET routes are not mutating: assert none needs an entry, but add an explicit test that each `support.read` GET writes its row)

**Interfaces:**
- Consumes: `SupportSession` rows (Task 2), `AuditEntry.supportSessionId` (Task 1), existing `VisitsService.list/get(tx, actor, …)`, `LocationsService.list(tx, actor)`, `UsersService.list(tx, actor)`, `AuditViewService.list/get(tx, actor, …)`.
- Produces: `syntheticActor(tenantId: string, userId: string): Actor` (empty `permissions` set, `activeLocationId: null`, `sessionId`/`membershipId` empty-string-free placeholders documented in the code); `SupportReadService.read<T>(requestId: string, adminId: string, sessionId: string, resource: string, detail: unknown, fn: (tx: Tx, actor: Actor) => Promise<T>): Promise<T>`.
- Routes (operation ids): `GET platform/support/sessions/:sessionId/tenant` (`getSupportTenant`), `/locations` (`listSupportLocations`), `/users` (`listSupportUsers`), `/visits` (`listSupportVisits`, query = `ListVisitsQuerySchema`), `/visits/:id` (`getSupportVisit`), `/audit` (`listSupportAudit`, query = `AuditListQuerySchema`), `/audit/:id` (`getSupportAuditEvent`). Responses reuse the existing staff contract schemas; `tenant` returns `TenantSummary`.

- [ ] **Step 1: Write failing unit test**: `syntheticActor('t','u')` has `permissions.size === 0`, `tenantId==='t'`, `activeLocationId===null`.
- [ ] **Step 2: Write failing integration tests** with two seeded tenants (A with visits/locations/users, B with its own): each of the seven routes with an active session on A returns A data only and never an id of B; each successful read writes exactly one `support.read` row (`tenant_id` A, `actor_user_id` admin, `support_session_id` set, `after` holds the resource and filters but no response body); the tenant's staff audit view shows the row; ended session, expired session (via `t.seed.query` update), and a session owned by another admin each return 403 `{code:'support_session_inactive'}` with identical bodies, and each persists one `support.read.denied` row (owned sessions with that tenant id; unknown or foreign ones with `tenant_id` null) even though the request failed; a read where the audit insert is forced to fail (drop-in: pass a `detail` that cannot be serialized is not allowed — instead stub `AuditWriter.write` via a Nest override to throw for `support.read`) returns 500 and returns no data; inside `read`, `fn` that attempts an `insert into customer …` fails with a read-only transaction error (unit-level via the service with a real tx in the integration file); staff token → 401 on all seven routes; no media bytes route exists (assert route table has no `/media` under `platform/support`).
- [ ] **Step 3: Run; expected FAIL.**
- [ ] **Step 4: Implement `read`**: inside `txRunner.platform({userId: adminId, requestId}, async (tx) => { … })`: select the session `where id=$1 and platform_user_id=$2`; compute activity with `now()` from the database (`select now()` in the same query); if not active, write `support.read.denied` (tenant id when row exists) and **return a discriminated result instead of throwing**; after the transaction commits, throw `ForbiddenException({code:'support_session_inactive'})`. When active: write `support.read` with `supportSessionId`, `tenantId`, `subjectType: resource`, `after: detail`; then `set local transaction_read_only = on`; then `set_config('app.tenant_id', tenantId, true)`; call `fn(tx, syntheticActor(...))`. Wire the controller with `@PlatformRoute()`, passing `req.query` through the existing query schemas (reuse their DTO classes if exported, else `createZodDto` the schema). `tenant` runs `TenantsService`'s summary query for the session tenant (extract `summaries` to a public method rather than duplicating).
- [ ] **Step 5: Run unit and integration tests, then the whole server integration suite (`pnpm test:int`); expected PASS.**
- [ ] **Step 6: Commit** `#20: add audited read-only support reads`.

### Task 4: API client and strings

**Files:**
- Modify: `packages/i18n/src/locales/{tr,en,es}.json` (or the repo's locale files; follow `admin.tenants.*`), generated `packages/api-client` output via `pnpm api:generate`
- Test: locale parity test already in `@ge/i18n` (run it)

**Interfaces:**
- Produces: hooks `useStartSupportSession`, `useListSupportSessions`, `useEndSupportSession`, `useGetSupportTenant`, `useListSupportLocations`, `useListSupportUsers`, `useListSupportVisits`, `useGetSupportVisit`, `useListSupportAudit`, `useGetSupportAuditEvent`; i18n keys under `admin.support.*` (title, empty, start form labels `tenant`, `reason`, `duration`, `start`; `banner.endsIn`, `banner.end`, `ended`, `expired`; tab labels `overview`, `locations`, `users`, `visits`, `audit`; `error.inactive`, `error.tooMany`).

- [ ] **Step 1:** add keys to all three locales (TR/EN/ES, follow existing admin copy tone); run the i18n parity test; expected PASS.
- [ ] **Step 2:** `pnpm api:generate`, then `pnpm api:check`; expected clean and the hooks above exist.
- [ ] **Step 3: Commit** `#20: regenerate the API client and add support strings`.

### Task 5: Admin PWA support screens

**Files:**
- Create: `apps/admin/src/routes/support.tsx`, `apps/admin/src/routes/support-session.tsx`, `apps/admin/src/support/session-banner.tsx`, `apps/admin/src/support/use-countdown.ts`, `apps/admin/src/support/support.test.tsx`
- Modify: `apps/admin/src/app/router.tsx`, `apps/admin/src/layout/shell.tsx` (nav link "Support"), `apps/admin/src/routes/admin-flow.test.tsx` only if the nav test counts links

**Interfaces:**
- Consumes: Task 4 hooks and keys; `StatusBadge`, `PageCard` from existing layout/ui.
- Produces: routes `/support` (`supportRoute`) and `/support/$sessionId` (`supportSessionRoute`) under `authedRoute`; `useCountdown(expiresAt: string, now?: () => number): { remainingMs: number; expired: boolean }`; `<SessionBanner session onEnd />`.

- [ ] **Step 1: Write failing Vitest tests** (`support.test.tsx`, follow `admin-flow.test.tsx` helpers): start form disables Start until reason ≥10 chars and a tenant is chosen, posts `{tenantId, reason, durationMinutes}`; list shows state badges; session screen shows tenant name, reason and a countdown that reaches the expired state with fake timers, after which no further read request is issued and the "session ended" message shows; End button calls the end endpoint; a 403 `support_session_inactive` response renders `admin.support.error.inactive`; tabs render Locations, Users, Visits, Audit data from mocked responses and contain no `<form>` or input in the read screens.
- [ ] **Step 2: Run; expected FAIL.**
- [ ] **Step 3: Implement** hook, banner, routes and tabs (read-only tables/lists in the visual style of `tenants.tsx`); register routes in `router.tsx`; add nav link.
- [ ] **Step 4: Run `pnpm --filter @ge/admin test`, `pnpm lint`, `pnpm typecheck`; expected PASS.**
- [ ] **Step 5: Commit** `#20: add the admin support session screens`.

### Task 6: End-to-end test, docs, final checks

**Files:**
- Create: `e2e/tests/support-sessions.spec.ts` (follow the neighbouring admin/provisioning spec for fixtures)
- Modify: `docs/FLOWS.md`, `docs/ERD.md`, `docs/PLAN.md`, `docs/WORKFLOW.md` (only if it lists audit actions), `docs/PARITY.md`, `README.md`

- [ ] **Step 1: Write the e2e flow**: platform admin signs in, provisions a tenant, opens a support session, sees the tenant's visits and audit tab, ends the session, and the next read in the UI shows the ended state / the API returns 403.
- [ ] **Step 2: Update docs**: FLOWS (platform support flow and a sequence of one audited read), ERD (support session rules: active definition, check, index, audit id), PLAN (4b-1 coverage and remaining 4b-2/4b-3), PARITY (admin support screens entry), README (admin PWA section), WORKFLOW action list if present.
- [ ] **Step 3: Run the full gate**: `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm format:check` (or the repo's format script), `pnpm api:check`, `pnpm test:int` in `apps/server`, `drizzle-kit check`, the e2e spec, `pnpm test:visual` if admin screens are covered. Expected: all pass; record anything not run.
- [ ] **Step 4: Commit** `#20: cover support sessions end to end and update docs`.
- [ ] **Step 5:** Self-review the whole branch diff (AGENTS.md forbids subagents), list "Rulings I made" and "Deferred minors". Do not push; ask the user for push/PR/merge approval.

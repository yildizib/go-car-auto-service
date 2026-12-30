# Slice 4b-2 — Home summary Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The staff home screen shows "Bugünün Özeti" (stat cards, scheduled appointments, open visits) from one permission-gated summary endpoint.

**Architecture:** A new `HomeSummaryService` + controller in `apps/server/src/front-desk/home/` builds each section only when the actor holds the key that guards its source data, using count and limited queries in the request transaction. A Zod contract in `@ge/contracts` feeds the regenerated orval client; the staff home route renders the sections it receives.

**Tech Stack:** NestJS 12/Fastify, Drizzle, Zod (`@ge/contracts`), orval (`@ge/api-client`), React 19 + TanStack Router/Query, i18next (`@ge/i18n`), Vitest 5, Testcontainers, Playwright.

**Spec:** `docs/superpowers/specs/2027-01-08-slice-4b2-home-summary-design.md`

## Global Constraints

- Authorization by permission key only; never branch on a role name. The route adds no key; each section checks its own: `visit.read` (both visit sections), `appointment.read`, `vehicle.read`, `customer.read`.
- Route `GET /api/v1/home/summary`, `@RequireActiveLocation()`; no query parameters.
- Lists are capped at 5 items; `count` is the full number.
- "Here" sections use the actor's `activeLocationId`; the tenant open-visit count spans all locations.
- Open visits: `status = 'open'`. Appointments: `status = 'scheduled'`, no day boundary.
- An actor with none of the keys receives `{}` (never `null` sections).
- All instants UTC. No new tables, no migration, no audit row for this read.
- English docs/code; UI strings TR/EN/ES.
- Never push, open a PR or merge without explicit user approval.

## Review Focus

- A user without `visit.read` must not learn any visit count through the summary — Task 1 key-matrix test.
- Counts must equal the number of rows the list endpoints return for the same filter (a count that ignores the cap, a list that ignores the location) — Task 1.
- Another tenant's rows never count even with the same location ids pattern — Task 1.
- A closed, canceled, converted or canceled-appointment row never appears — Task 1.
- The screen with zero data and with an empty `{}` summary shows empty states / only quick actions, not a blank card or a crash — Task 3.

---

### Task 1: Contract, service, controller and integration tests

**Files:**
- Create: `packages/contracts/src/schemas/home.ts` (export from the contracts index like its neighbors), `apps/server/src/front-desk/home/home-summary.service.ts`, `apps/server/src/front-desk/home/home.controller.ts`, `apps/server/test/front-desk/home-summary.int.test.ts`, `packages/contracts/src/schemas/home.test.ts`
- Modify: `apps/server/src/front-desk/front-desk.module.ts`

**Interfaces:**
- Produces (contracts): `HomeVisitSchema` (`id`, `locationId`, `customerName`, `plate`, `odometerKm: int|null`, `openedAt`), `HomeAppointmentSchema = AppointmentViewSchema` fields reused, `HomeSummarySchema` with optional `openVisitsHere {count, items}`, `openVisitsTenant {count}`, `scheduledAppointments {count, items}`, `registry {vehicles?, customers?}` (meta id `HomeSummary`); types `HomeSummary`.
- Produces (server): `HomeSummaryService.summary(tx: Tx, actor: Actor): Promise<HomeSummary>`; operationId `getHomeSummary`.

- [ ] **Step 1: Write failing tests.** `home.test.ts`: an empty object, a partial summary and a full one parse; an unknown extra section key is stripped or rejected as the neighbors do; a negative count is rejected. `home-summary.int.test.ts` (seed with `seedFrontDesk`, tenants A and B, two locations): (a) full-permission actor gets all sections, counts match seeded data, items capped at 5 with `count` 7 when 7 are open here; (b) other-location open visits count only in `openVisitsTenant`; (c) closed and canceled visits and canceled/converted appointments are excluded; appointments ordered by `scheduledAt` ascending; (d) key matrix: with only `visit.read` the response has the two visit sections and no other key present; only `appointment.read` → only appointments; only `customer.read` → `registry.customers` only; no keys → `{}`; (e) tenant B rows never appear in A's numbers; (f) a token with no active location gets `409 location_inactive` (shared guard); no token gets `401`.
- [ ] **Step 2: Run to verify failure.** `cd apps/server && pnpm exec vitest run -c vitest.int.config.ts test/front-desk/home-summary.int.test.ts` — Expected: FAIL (route `404`/schema missing).
- [ ] **Step 3: Implement the schemas** in `home.ts`, building on `VisitViewSchema`/`AppointmentViewSchema` field types, and export them.
- [ ] **Step 4: Implement `HomeSummaryService.summary`** with one count query and one limited query per section (explicit `tenant_id` filter plus the location filter for "here"; customer name and plate from the same joins `VisitsService.list` uses; reuse `AppointmentsService.toViews` for appointment items if it is reachable, else add a small exported helper there). Include a section only when `actor.permissions` contains its key.
- [ ] **Step 5: Add `HomeController`** (`@ApiTags('front-desk')`, `@Controller('home')`, `@Get('summary')`, `@RequireActiveLocation()`, `@ApiOperation({ operationId: 'getHomeSummary' })`) and register controller and service in `FrontDeskModule`.
- [ ] **Step 6: Run to verify pass.** Same command plus `pnpm --filter @ge/contracts test` — Expected: PASS.
- [ ] **Step 7: Commit** `#21: add the permission-gated home summary endpoint`.

### Task 2: API client and strings

**Files:**
- Modify: `packages/api-client` (generated output via `pnpm api:generate`), `packages/i18n/src/locales/{tr,en,es}/common.json`

**Interfaces:**
- Consumes: Task 1 operation `getHomeSummary`.
- Produces: hook `useGetHomeSummary`; keys under `frontDesk.home`: `subtitle` (location · session label not needed; heading exists as `title`), `cards.openHere`, `cards.scheduled`, `cards.openTenant`, `cards.registry`, `cards.checkInHint`, `cards.allLocations`, `cards.search`, `lists.appointments`, `lists.openVisits`, `lists.all`, `lists.noAppointments`, `lists.noVisits`, `lists.checkIn`, `lists.open`, `error`.

- [ ] **Step 1: Add the strings** in TR/EN/ES, wording from the prototype (`docs/pwa-prototype/staff.js`, `viewHome`) for TR/EN/ES.
- [ ] **Step 2: Regenerate** with `pnpm api:generate`, rebuild `@ge/i18n` and `@ge/api-client` (`pnpm --filter <pkg> build`), confirm `useGetHomeSummary` exists in `packages/api-client`.
- [ ] **Step 3: Run** `pnpm typecheck` and the i18n parity test if present — Expected: exit 0.
- [ ] **Step 4: Commit** (generated output included, so `pnpm api:check` passes) `#21: regenerate the API client and add home strings`.

### Task 3: Staff home screen

**Files:**
- Create: `apps/staff/src/front-desk/home/home-summary.tsx`, `apps/staff/src/front-desk/home/home-summary.test.tsx`
- Modify: `apps/staff/src/routes/index.tsx`

**Interfaces:**
- Consumes: `useGetHomeSummary`; the intake route search `{ appointmentId }`; `formatInstant` from `apps/staff/src/time/local-time.js`.
- Produces: `HomeSummaryPanel` component rendered under the quick actions.

- [ ] **Step 1: Write failing tests** (stub with `renderApp`/`json` helpers like `visits-page.test.tsx`): (a) full summary renders four cards with the numbers and both lists with plate, customer, and formatted time; (b) each section is hidden when absent from the response (four cases), the others still render; (c) `{}` renders no cards and no lists, the quick actions stay; (d) zero counts show the empty-state strings; (e) the check-in button links to `/intake?appointmentId=<id>`; (f) a failed request shows the retry callout; (g) the card row is a single column on narrow widths via the same responsive classes the other staff grids use (assert the class, not pixels).
- [ ] **Step 2: Run to verify failure.** `pnpm --filter @ge/staff exec vitest run src/front-desk/home` — Expected: FAIL.
- [ ] **Step 3: Implement `HomeSummaryPanel`** following the prototype (`viewHome`) with the shared `@ge/ui` card, badge and button parts; mount it in `routes/index.tsx` below the quick actions; show skeleton cards while loading.
- [ ] **Step 4: Run to verify pass.** Same command, then `pnpm --filter @ge/staff test` — Expected: PASS.
- [ ] **Step 5: Commit** `#21: add the staff home summary screen`.

### Task 4: End to end, parity and docs

**Files:**
- Create: `e2e/tests/home-summary.spec.ts`
- Modify: `e2e/tests/parity.spec.ts` (home screen expectations if it audits the heading only, add the cards), `docs/PARITY.md`, `docs/FLOWS.md`, `docs/PLAN.md`, `README.md` (if it lists routes)

- [ ] **Step 1: Write the e2e spec**: provision a tenant, create an appointment and open a visit through the API, sign in once (staff sign-in is rate limited), open the home screen and assert the card numbers, one appointment row, one visit row, and that "Araç Geldi" opens the intake wizard.
- [ ] **Step 2: Run** `pnpm test:e2e -- home-summary` against the rebuilt stack (`docker compose up -d --build api proxy`) — Expected: PASS.
- [ ] **Step 3: Update docs**: PARITY home row to verified with the screenshot comparison done in Step 4; FLOWS home and route; PLAN 4b-2 coverage and "remaining: 4b-3".
- [ ] **Step 4: Run the gate**: `pnpm lint`, `pnpm typecheck`, `pnpm test`, `npx prettier --check .`, `pnpm api:check`, `cd apps/server && pnpm test:int`, `pnpm test:visual` and compare the home screen against the prototype; remove `e2e/test-results` and `e2e/visual-output`.
- [ ] **Step 5: Commit** `#21: cover the home summary end to end and update docs`.

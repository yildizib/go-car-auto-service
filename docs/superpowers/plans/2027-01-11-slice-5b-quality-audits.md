# Slice 5b Quality Audits Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task (inline, no subagents; project rule). Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Pin accessibility, security and load behavior of the two PWAs and the Compose stack with tests that fail on regression, and fix what they find.

**Architecture:** Audits are ordinary tests in existing suites: Playwright specs in `e2e/` (axe scan, stack security checks), Vitest server integration tests (rate limits, error bodies, token confusion), a `pnpm audit` gate in the `checks` CI job, and a plain Node load script run by the `stack` CI job.

**Tech Stack:** `@axe-core/playwright`, Playwright, Vitest + Fastify `inject`, Node 26 (native TypeScript stripping for the load script), Docker Compose stack.

**Spec:** `docs/superpowers/specs/2027-01-10-slice-5b-quality-audits-design.md` (builds on `2027-01-10-slice-5-hardening-design.md`).

## Global Constraints

- Branch `codex/feature/audits-26` cut from the branch holding this plan; commits `#26: <summary>` ending with `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`, a blank line, `AI-claude-sonnet-5-5`. No push, PR or merge unless the user asks.
- Shell commands go through `rtk`; no subagents; nothing outside the project is contacted (the advisory lookup of `pnpm audit` against the package registry is the one existing exception and is the spec's chosen mechanism).
- No secrets or personal paths in the repo; load-test credentials are generated per run.
- Docs in English under `docs/`; UI strings changed by accessibility fixes go through the TR, EN and ES `common.json` files.
- axe tags: `wcag2a`, `wcag2aa`, `wcag21a`, `wcag21aa`. Fail on `serious` and `critical` only.
- Load thresholds (p95): reads 400 ms, intake writes 800 ms, photo upload 1500 ms; error rate under 1%; zero `5xx`. Profiles: ci = 10 users, 30 s; full = 20 users, 5 min.
- `pnpm audit --prod --audit-level high` fails the build; waivers live in `.github/audit-waivers.md` with advisory id, reason, review date at most 90 days out.
- Full gate before reporting done: `pnpm lint`, `pnpm typecheck`, `pnpm test`, `prettier --check .`, `pnpm api:check`, server integration (`pnpm --filter @ge/server test:int`), stack scripts, full e2e, visual config.

## Review Focus

- Refresh endpoints (`/auth/refresh`, `/platform/auth/refresh`) have no rate limit today; a stolen or looped cookie can hammer them. Expect `429` after the configured max (Task 2).
- CI raises `AUTH_RATE_LIMIT_MAX` to 1000 on the stack; limit tests must set their own value so they do not depend on it (Task 2).
- Error bodies for unknown routes, malformed JSON and a thrown `5xx` must not contain stack frames, file paths or SQL (Task 2).
- A refresh cookie value presented as a bearer token, and an access token presented as a refresh cookie, must both give `401` (Task 2).
- `Secure` cookie flag cannot be asserted on the plain-HTTP CI stack; production default (`COOKIE_SECURE` unset means true) must still be pinned (Task 2).
- Axe on pages that only render after data loads can pass on an empty skeleton; scans must wait for the page's main heading and for loading states to end (Task 1).
- The media upload limit per visit makes a load loop fail with `409 media_limit_reached`; the load script uses a fresh visit per upload (Task 4).

---

### Task 1: Accessibility scan of both PWAs

**Files:**
- Modify: `e2e/package.json` (devDependency `@axe-core/playwright`), `pnpm-lock.yaml`
- Create: `e2e/support/a11y.ts`, `e2e/tests/a11y.spec.ts`
- Modify: whatever route, component or locale files the findings point at (`apps/staff/src/**`, `apps/admin/src/**`, `packages/i18n` locale files)

**Interfaces:**
- Produces: `scanPage(page: Page, label: string): Promise<void>` in `e2e/support/a11y.ts`. It runs axe with the four tags, prints every violation (id, impact, target selectors) with `label`, and throws via `expect` when any has impact `serious` or `critical`. Callers must have waited for the page's main heading first.
- Consumes: `provisionAndSignIn`, `accessToken`, `seedOpenVisit` from `e2e/support/tenant.ts`; `createPlatformAdmin` from `e2e/support/stack.ts`; `totpNow` from `e2e/support/totp.ts`.

- [ ] **Step 1: Add the dependency.** `rtk pnpm --filter @ge/e2e add -D @axe-core/playwright`; run `node scripts/check-license.mjs` and note the license in the PR (it must pass the repo's allow list; if it does not, stop and ask).
- [ ] **Step 2: Write `scanPage`** in `e2e/support/a11y.ts` as described in Interfaces.
- [ ] **Step 3: Write `a11y.spec.ts` failing first.** One serial describe per app, running on both projects (mobile and desktop; do not skip mobile). Staff app: provision a tenant once and sign in once per project (sign-in is rate limited per IP, so the staff flow runs once per project and shares the session in one test file with `test.describe.configure({ mode: 'serial' })`), seed one open visit, then scan `/login` (also with the error state after a wrong password), `/` , `/appointments`, `/visits`, `/visits/<id>`, `/customers`, `/customers/<id>`, `/intake`, `/team`, `/audit`, `/change-password`, plus `/select-tenant` and `/select-location` if reachable by the seeded user (record in the PR if not reachable). Admin app: sign in as a platform admin and scan `/admin/login`, `/admin/tenants`, `/admin/provision`, `/admin/support`, `/admin/system`, and `/admin/support/<id>` if a support session can be opened by the existing helpers. Add the login page scan in the TR, EN and ES locales. Each scan waits for the route's heading or a stable landmark before calling `scanPage`.
- [ ] **Step 4: Run it and record the findings.** `rtk pnpm --filter @ge/e2e exec playwright test a11y.spec.ts` with the stack up (`docker compose up -d --build --wait`, `.env` copied from `.env.example` plus `AUTH_RATE_LIMIT_MAX=1000`, restored afterwards). Expected: FAIL with the real violations listed. Paste the violation ids in the ledger.
- [ ] **Step 5: Fix each serious or critical finding** in the app code (labels, names, contrast tokens, focus order, landmark roles). Each fix keeps the matching vitest tests green; add a component test only where the fix adds behavior. Violations that are moderate or minor stay reported, not failing. If a finding needs a design decision (a colour from the prototype) record a ruling in the ledger and pick the smallest compliant change.
- [ ] **Step 6: Re-run.** Expected: `a11y.spec.ts` passes on both projects. Run the visual config (`test:visual`) and the parity spec to confirm fixes did not change the look beyond the fix; update `docs/PARITY.md` only if a fix deliberately differs from the prototype.
- [ ] **Step 7: Commit** `#26: scan both PWAs with axe and fix the findings`.

### Task 2: Server security tests and the refresh rate limit

**Files:**
- Create: `apps/server/test/security/refresh-rate-limit.int.test.ts`, `apps/server/test/security/error-bodies.int.test.ts`, `apps/server/test/security/token-confusion.int.test.ts`, `apps/server/test/security/cookie-flags.int.test.ts`
- Modify: `apps/server/src/auth/staff/auth.controller.ts`, `apps/server/src/platform/auth/platform-auth.controller.ts` (the `refresh` handlers), and any error filter the error-body test points at.

**Interfaces:**
- Consumes: `startTestApp`, `t.seed.*` from `apps/server/test/support/app.ts` and `seed.ts`; `authRateLimitMax()` from `apps/server/src/common/auth-rate-limit.ts` (reads `AUTH_RATE_LIMIT_MAX` when the controller module loads, so a test that needs another limit sets the variable before importing the app, as `staff-auth.int.test.ts` does for its limit; read it first).
- Produces: the two `refresh` routes carry `@RouteConfig({ rateLimit: { max: authRateLimitMax(), timeWindow: '1 minute' } })` and document a `429` response (`ErrorDto`); the OpenAPI document changes, so run `pnpm api:generate` and commit the client.

- [ ] **Step 1: Write the failing refresh test.** For each of `/api/v1/auth/refresh` and `/api/v1/platform/auth/refresh`: from one `remoteAddress`, call `max + 1` times with an invalid cookie; assert the first `max` return `401` and the next returns `429` with body `{ code: 'rate_limited' }`. Name: `the refresh route returns 429 after the per-minute limit`.
- [ ] **Step 2: Run it.** `rtk pnpm --filter @ge/server test:int -- test/security/refresh-rate-limit.int.test.ts`. Expected: FAIL (never `429`).
- [ ] **Step 3: Add the rate limit** to both `refresh` handlers and the `@ApiResponse({ status: 429 ... })`. Regenerate the client: `rtk pnpm --filter @ge/contracts build && rtk pnpm api:generate`; `rtk pnpm api:check` must pass. Re-run the test. Expected: PASS.
- [ ] **Step 4: Error body test.** Requests to an unknown route, a login with malformed JSON, a login with a body failing validation, and a route forced to throw a non-HTTP error (use the existing test probe controller in `apps/server/test/support/probe.controller.ts`; add a throwing route there if none exists). Assert the response JSON has only `code` (and documented fields) and the serialized body matches none of `/\bat .*\(/u`, `/node_modules/u`, `/\.ts:\d+/u`, `/select |insert |update /iu`. Name: `error bodies never carry stack frames, paths or SQL`. If it fails, fix the exception filter, not the test.
- [ ] **Step 5: Token confusion test.** Sign in as staff and as platform admin (seed helpers); take the refresh cookie value and send it as `authorization: Bearer <cookie>` to `GET /api/v1/auth/me` and `GET /api/v1/platform/auth/me`: both `401`. Send an access token as the refresh cookie to both refresh routes: `401`. Names: `a refresh cookie is not accepted as a bearer token`, `an access token is not accepted as a refresh cookie`.
- [ ] **Step 6: Cookie flag test.** Start the app with `COOKIE_SECURE` unset; assert the staff and platform sign-in `set-cookie` headers contain `HttpOnly`, `Secure`, `SameSite=Strict` and the configured `Path`. Start another with `COOKIE_SECURE=false` and assert `Secure` is absent (this is what the CI stack does). Name: `session cookies are Secure by default and Secure can only be turned off explicitly`.
- [ ] **Step 7: Run the whole server integration suite.** Expected: all pass (the pre-existing 429 test in `staff-auth.int.test.ts` keeps passing). Existing tenant isolation (`front-desk-isolation`, `operations-isolation`, `templates-isolation`), sign-in rate limit and staff-token-on-platform tests already cover those spec items and are not duplicated; note this in the ledger.
- [ ] **Step 8: Commit** `#26: limit refresh attempts and pin the server security behavior`.

### Task 3: Stack security spec and the dependency audit gate

**Files:**
- Create: `e2e/tests/security.spec.ts`, `.github/audit-waivers.md`, `scripts/check-audit.mjs`
- Modify: `package.json` (script `audit:prod`), `.github/workflows/ci.yml` (checks job step)

**Interfaces:**
- Produces: `node scripts/check-audit.mjs` runs `pnpm audit --prod --audit-level high --json`, drops advisories whose id is listed in `.github/audit-waivers.md`, exits non-zero when any remain, and exits non-zero when a waiver is older than its review date (format per waiver line: `<advisory id> | <reason> | review by YYYY-MM-DD`, review date at most 90 days from the commit date is checked in the script test). `pnpm audit:prod` calls it.

- [ ] **Step 1: Write `security.spec.ts` failing first** (runs once per project where noted; no sign-in needed for the header checks). Header checks via `page.request.get`: for `/`, `/admin/`, `/api/v1/health`: `content-security-policy` contains `frame-ancestors 'none'` and `default-src 'self'`, `x-content-type-options` is `nosniff`, `referrer-policy` is `same-origin`, no `server` header. HTML routes have `cache-control: no-cache`; one hashed asset URL (extract from the served `index.html`) has `immutable`. Cookie checks, desktop project only: provision and sign in as staff (`provisionAndSignIn`), assert the `set-cookie` of the refresh cookie has `HttpOnly` and `SameSite=Strict` (and `Secure` only when `baseURL` starts with `https://`). Run it. Expected: PASS where the stack already complies; any FAIL is a finding to fix in `infra/caddy/Caddyfile` (and `Caddyfile.dev` if it applies), re-run to PASS.
- [ ] **Step 2: Prove it can fail.** Temporarily remove `X-Content-Type-Options` from the Caddyfile, rebuild the proxy, confirm the spec fails on that header, restore it. Record in the ledger.
- [ ] **Step 3: Write the audit script and its test.** `scripts/check-audit.mjs` plus a small Vitest or node test next to it (match how `scripts/check-license.mjs` is tested, if at all; otherwise a `node --test` file) covering: no advisories, an advisory without waiver fails, a waived advisory passes, an expired waiver fails, a waiver with a review date over 90 days out fails. Write the test first and watch it fail, then implement.
- [ ] **Step 4: Run it for real.** `rtk pnpm audit:prod`. Fix high or critical advisories by upgrading; if none can be fixed, add a waiver line with reason and date. Record the outcome in the ledger.
- [ ] **Step 5: Wire CI.** Add `- run: pnpm audit:prod` to the `checks` job after install. Add the policy and waiver format to a short header in `.github/audit-waivers.md`.
- [ ] **Step 6: Commit** `#26: add the stack security spec and the dependency audit gate`.

### Task 4: Load test

**Files:**
- Create: `e2e/load/load-test.ts`, `e2e/load/stats.ts`, `e2e/load/stats.test.ts`, `e2e/fixtures/load-photo.jpg` (a valid JPEG of about 300 KB, generated once and committed; no personal content), `scripts/check-load.sh`
- Modify: `.gitignore` (`load-output/`), `.github/workflows/ci.yml`, `e2e/package.json` (scripts `load`, `load:full`), `e2e/tsconfig.json` (`allowImportingTsExtensions`, include `load`)

**Interfaces:**
- Produces: `percentile(sortedMs: number[], p: number): number` and `evaluate(results: RequestResult[], thresholds: Thresholds): { table: Row[]; failures: string[] }` in `stats.ts`, where `RequestResult = { kind: 'read' | 'write' | 'upload'; ms: number; status: number }`. `check-load.sh [ci|full]` exits non-zero when `failures` is non-empty.
- Consumes: `createPlatformAdmin` (`e2e/support/stack.ts`) and `totpNow` (`e2e/support/totp.ts`) imported with `.ts` extensions; platform routes `POST /api/v1/platform/auth/login` and `/totp`, `POST /api/v1/platform/tenants` (read `apps/admin/src/routes/provision.tsx` and the contracts for body and response shapes); staff `POST /api/v1/auth/login`, `/password`; `/customers`, `/vehicles`, `/visits`, `GET /visits`, `GET /visits/:id`, `POST /visits/:id/media` (multipart field `file`), as used in `seedOpenVisit`.

- [ ] **Step 1: Write `stats.test.ts` first** (Vitest in the e2e package or a `node --test` file; match what the package can run, and add the script). Cases: `percentile([..], 95)` on known arrays (single value, 100 values 1..100 gives 95); `evaluate` flags a read p95 of 401 ms, an intake write p95 of 801 ms, an upload p95 of 1501 ms, an error rate of 1% or more, and any 5xx; counts `429` as an error (the load run must not trip limits). Run it. Expected: FAIL (module missing).
- [ ] **Step 2: Implement `stats.ts`.** Run the test. Expected: PASS.
- [ ] **Step 3: Implement `load-test.ts`.** Flow: create a platform admin (CLI), sign in with TOTP, provision a uniquely named tenant (ruling: the platform API has no tenant delete, so the seeded tenant stays in the stack database; the stack is throwaway and the RUNBOOK says so); sign the tenant admin in with its temporary password and change it; then for each virtual user (profile ci: 10, full: 20) sign in once as the tenant admin-created staff or reuse the admin session per user if user creation needs more than the existing endpoints (record the choice as a ruling). Each user loops until the duration ends, picking per iteration by weight: 70% read (`GET /visits`, `GET /visits/:id`), 20% intake (customer, vehicle with a unique plate, visit), 10% upload (create a fresh visit, then upload `load-photo.jpg`). Time every request with `performance.now()`, collect `RequestResult`s, call `evaluate`, print the table (kind, count, p50, p95, max, errors), write `load-output/summary.json`, and exit 1 on failures. Thresholds are constants at the top of the file. The base URL comes from `E2E_BASE_URL`, default `http://localhost:8080`; a non-localhost base URL is refused unless `LOAD_ALLOW_REMOTE=1` (the spec forbids hitting other hosts).
- [ ] **Step 4: `scripts/check-load.sh`.** `set -euo pipefail`, takes `ci` (default) or `full`, runs `node load/load-test.ts --profile <p>` through the e2e package, and prints the summary path. Make it executable.
- [ ] **Step 5: Run against the local stack** (ci profile, then full profile once). Expected: PASS; paste both summary tables into the ledger. If a threshold fails by a small margin, find the cause first (slow query, missing index) before touching the number; a threshold change needs the measured values in the commit message.
- [ ] **Step 6: Wire CI.** In the `stack` job after the e2e steps add `- run: ./scripts/check-load.sh ci` and upload `load-output/` as an artifact (`if: always()`, `if-no-files-found: ignore`).
- [ ] **Step 7: Commit** `#26: add the working-day load test`.

### Task 5: Documents and full gate

**Files:**
- Modify: `docs/PLAN.md`, `docs/WORKFLOW.md`, `docs/RUNBOOK.md`, `README.md`; `docs/FLOWS.md` only if a user-visible flow changed.

- [ ] **Step 1: Docs.** `docs/PLAN.md`: replace the "5b is pending" sentence with a 5b paragraph (what runs where, links to the design and this plan) and list any deferred findings as follow-ups with the reason. `docs/WORKFLOW.md`: add the new checks (a11y and security specs, `audit:prod`, `check-load.sh`). `docs/RUNBOOK.md`: the audit policy and waiver format, how to run the load test (ci and full), that the load tenant stays in the stack database, and the manual screen-reader follow-up. `README.md`: the new commands.
- [ ] **Step 2: Full gate**, every command through `rtk`, outputs read: `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm exec prettier --check .`, `pnpm api:check`, `node scripts/check-license.mjs`, `pnpm audit:prod`, `pnpm --filter @ge/server test:int`, `./scripts/smoke-stack.sh`, `./scripts/check-backup.sh`, `./scripts/check-offsite.sh`, `./scripts/check-alerts.sh`, `./scripts/check-load.sh ci`, full e2e (with `AUTH_RATE_LIMIT_MAX=1000` added to `.env` temporarily and restored afterwards), and `test:visual`. Expected: all pass.
- [ ] **Step 3: Commit** `#26: document the 5b audits and finish the gate`.

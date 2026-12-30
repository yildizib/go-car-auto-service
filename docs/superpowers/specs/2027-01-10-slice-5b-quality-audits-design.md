# Slice 5b: quality audits (design addendum)

Issue: #26. Builds on `2027-01-10-slice-5-hardening-design.md` (the "5b outline"). Slice 5a (operations) is merged. This addendum fixes the details of the three audits so a plan can be written without further questions.

## Why

The two PWAs have never been measured for accessibility, hardening or load. A pilot workshop will use phones in a noisy garage, so these gaps have to be found before real users depend on the system, and the checks have to keep running so the findings do not return.

## Goals

- Every route of both PWAs passes an automated WCAG 2.1 AA scan at phone and desktop widths, with no serious or critical findings.
- Security-relevant behavior (cookies, headers, rate limits, tenant isolation, dependency advisories) is pinned by tests that fail if it regresses.
- A scripted working day runs against the Compose stack and fails when latency or error rate crosses written thresholds.
- Findings are fixed in the same PR when small; larger ones are recorded in `docs/PLAN.md` as follow-ups with the reason they were deferred.

## Non-goals

- Penetration testing, fuzzing, or a third-party audit.
- Manual screen-reader testing (recorded as a follow-up in the runbook).
- Capacity planning beyond the pilot size (one workshop group, up to 20 staff users).
- A load test against production or any host other than the local Compose stack.

## Approaches considered

1. **Audits as ordinary tests in the existing suites (chosen, my call).** Axe and security checks are Playwright specs in `e2e/`, the HTTP-layer security checks are server integration tests, and the load test is a Node script run by CI after the e2e suite. No new service, one new dev dependency (`@axe-core/playwright`).
2. **A separate audit job and report pipeline.** Dedicated workflow, HTML reports, scheduled runs. More visibility, but a second place to maintain and findings that nobody has to fix to merge.
3. **External scanners (OWASP ZAP, k6, Lighthouse CI).** Broader coverage, but heavy images, slow CI and results that are hard to turn into stable pass/fail thresholds for a pilot.

Approach 1 keeps the gate in the place the team already looks at.

## Accessibility

- New `e2e/tests/a11y.spec.ts` using `@axe-core/playwright` with tags `wcag2a`, `wcag2aa`, `wcag21a`, `wcag21aa`.
- Routes: every route in `apps/staff/src/routes` and `apps/admin/src/routes`. Pages that need data (customer detail, visit detail, intake, support session, System) are visited after seeding through the API, as the existing specs do. Both projects (mobile Pixel 7, desktop 1280x800) run.
- Fail on `serious` and `critical` violations. `minor` and `moderate` are printed in the test output and recorded in the PR, not failing.
- States scanned beyond the first render: the login error state, an open dialog or menu where one exists, and the TR, EN and ES locales for the login page (contrast and labels are locale independent, so other pages run in the default locale only).
- Exceptions need a comment naming the rule, the element and the reason; there are none at the start.

## Security

Checks are split by where the behavior lives.

**Stack checks, `e2e/tests/security.spec.ts` (needs Caddy, so it runs against the stack):**
- Response headers on `/`, `/admin/` and `/api/v1/health`: `Content-Security-Policy` (with `frame-ancestors 'none'`), `X-Content-Type-Options: nosniff`, `Referrer-Policy: same-origin`, no `Server` header; `Cache-Control: no-cache` on HTML and `immutable` on hashed assets.
- Session cookies after staff and platform sign-in: `HttpOnly`, `SameSite`, `Path`; `Secure` is asserted only when the base URL is HTTPS (CI runs on HTTP, so a separate unit-level assertion on the cookie options guards `Secure` in production mode).
- A refresh token cannot be used as an access token and vice versa.

**Server integration tests, `apps/server/test/security/`:**
- Rate limits: sign-in and refresh return `429` after the configured limit (the test sets `AUTH_RATE_LIMIT_MAX` itself, so CI's raised stack limit does not matter), and the limit resets after the window.
- Tenant isolation spot checks through HTTP: with a token for tenant A, `GET` and `PATCH` on a customer, visit and media object of tenant B return `404` (not `403`, so existence does not leak); list endpoints never include tenant B rows; a staff token is refused on `/platform/*`.
- No stack traces or SQL in `5xx` and validation error bodies.

**Dependency audit:** `pnpm audit --prod --audit-level high` runs in the `checks` CI job. Policy, recorded in `docs/RUNBOOK.md`: high and critical advisories in production dependencies fail the build; an advisory with no fix or no reachable path may be waived in `.github/audit-waivers.md` with the advisory id, reason and review date (at most 90 days out). Dev-only advisories are reported, not failing. Python (OCR) dependencies are covered by `uv pip list --outdated` being informational only; no failing gate for them in 5b.

## Load

- `scripts/load-test.mjs`, plain Node with `fetch`, no new dependency. `scripts/check-load.sh` starts nothing; it expects the stack to be up, reads the base URL from `E2E_BASE_URL` (default `http://localhost:8080`) and exits non-zero on a threshold breach.
- It seeds its own tenant through the platform API, then runs virtual users in a loop for the duration. One iteration is a working-day mix: sign-in (once per user), list and open visits (70% of requests), create customer plus vehicle plus visit through intake (20%), upload one 300 KB test photo to a visit (10%).
- Profiles: **ci** (10 virtual users, 30 s, run in the `stack` job after e2e) and **full** (20 virtual users, 5 min, run by hand before a release).
- Thresholds, applied per request class, measured on a CI runner:
  - reads: p95 under 400 ms
  - intake writes: p95 under 800 ms
  - photo upload: p95 under 1500 ms
  - error rate (any non-2xx other than expected `429`): under 1%
  - zero `5xx`
- The script prints a table (count, p50, p95, max, errors) and writes `load-output/summary.json` (git-ignored; CI uploads it as an artifact). Thresholds live in constants at the top of the script; the full profile uses the same ones.
- The script raises its own sign-in rate through the CI-wide `AUTH_RATE_LIMIT_MAX=1000`; on a stack with the default limit it signs in once per user and reuses the session, so it passes either way.
- Cleanup: the seeded tenant is removed through the platform API at the end, including on failure.

## Constraints

- Nothing outside the project is contacted: no external scanners, no uploads of results, advisory data comes from the package registry through `pnpm audit` as today.
- No secrets in scripts or reports; credentials for the load tenant are generated per run.
- All new text stays in English under `docs/`; UI strings changed by accessibility fixes go through the TR, EN and ES locale files.

## Left to the builder

- The exact fixes for each accessibility finding, and the layout of the seeding helper shared by `a11y.spec.ts` and `security.spec.ts`.
- Threshold tuning if the first CI runs show the numbers above are off by a wide margin. A change needs a line in the PR explaining the measured values; it is not a silent bump.
- Names of the integration test files and fixtures.

## Documents to update in the same change

`docs/PLAN.md` (5b paragraph and follow-ups), `docs/WORKFLOW.md` (new checks), `docs/RUNBOOK.md` (audit policy, how to run the load test, manual screen-reader follow-up), `README.md` (commands), and `docs/FLOWS.md` only if a user-visible flow changes.

## Acceptance

- `a11y.spec.ts` passes on both projects with no serious or critical violations and no undocumented exceptions.
- `security.spec.ts` and the server security integration tests pass; breaking a header, a cookie flag, a rate limit or a tenant check makes one of them fail (each was seen failing during the build).
- `pnpm audit --prod --audit-level high` passes or is waived under the recorded policy.
- `./scripts/check-load.sh` (ci profile) passes in the `stack` job; the full profile was run once locally and its summary is quoted in the PR.
- Full gate: lint, typecheck, test, prettier, `api:check`, server integration, e2e and visual parity.

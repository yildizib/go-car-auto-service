# Slice 5a Operations (alerts, incremental off-site media, System health page) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans (this project forbids subagents) to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A failed or stale backup reaches the operator by webhook, the nightly media copy sends only new files, and the platform admin sees backup age and disk space on a System page.

**Architecture:** `ge-backup` and `ge-offsite` write one status file; a new hourly `ge-watch` job in `db-backup` turns it into an alert state (the only place the state logic lives) and posts a webhook on change. The `api` reads both files through a read-only mount and serves them at `GET /api/v1/platform/system-health`; the admin PWA renders them. The off-site media tar becomes a content-addressed encrypted object store plus one encrypted manifest per day. No schema migration.

**Tech Stack:** POSIX sh on Alpine (busybox `crond`, `curl`, `age`, `df`, `sha256sum`), Docker Compose, NestJS + Zod contracts, Orval client, React + TanStack Router, Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2027-01-10-slice-5-hardening-design.md` (section "5a design"). Slice 5b is out of scope here and needs its own addendum.

## Global Constraints

- No SMTP, no paging service, no S3 or object store, no restic or borg; off-site targets stay `path` and `ssh`.
- No tenant-facing health screen; the endpoint is platform-token only (a staff token gets the same refusal as every `/platform` route).
- The status file and API response contain no host paths and no secrets. `ALERT_WEBHOOK_URL` is a secret: from `.env` only, never logged, never in the repo.
- Thresholds: dump stale after 30 h (`ALERT_STALE_HOURS`), off-site stale after 36 h, reminder every 24 h while bad, `disk_low` when free space is under 10% or 5 GiB, whichever is larger. Status file older than 36 h reads as `stale`, missing as `unknown`.
- Alert states, exactly: `ok`, `dump_failed`, `dump_stale`, `offsite_failed`, `offsite_stale`, `disk_low`.
- Webhook is sent only on a state change, a 24 h reminder, and one `recovered` message; payload `{"text","state","since","host"}`; `curl --fail --max-time 10`; a failed delivery is retried next hour (state not marked sent).
- Off-site objects: `objects/<sha256-of-plaintext>.age`; manifests `media-YYYY-MM-DD.manifest.age` listing `relative path, sha256, size, mode`. Keep `.partial` names, SHA-256 verification (over SSH too), then rename. Old `media-YYYY-MM-DD.tar.age` copies must still restore.
- Dates are UTC. Docs in English under `docs/`; update PLAN, FLOWS, WORKFLOW, RUNBOOK and the README in the same change. The prototype has no System screen: record that in `docs/PARITY.md`.
- Commit subject `#26: <summary>`; last lines `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`, blank line, `AI-claude-sonnet-5-5`. No push, PR or merge without explicit user approval. Run shell commands through `rtk`.

## Review Focus

- Status file missing, empty or half-written when `ge-watch` or the API reads it: watch stays quiet or reports `unknown`, never crashes, never sends `ok` (Tasks 2, 4).
- First ever run, no `.alert-state`: a healthy system sends nothing; a bad one sends once (Task 2).
- Webhook receiver down for hours, then back: exactly one message on recovery of delivery, not one per missed hour (Task 2).
- Media file renamed, deleted or changed between nights; names with spaces and unicode; empty media dir (Task 3).
- Retention must not delete an object still referenced by a kept manifest, and an interrupted run must not leave a manifest pointing at a missing object (Task 3).
- Disk meter with `0` or missing free bytes, or a clock-skewed future timestamp: no NaN, no negative age in the UI (Tasks 4, 5).

---

### Task 1: Status file producer

**Files:**
- Create: `infra/backup/ge-status.sh` (sourced helper), `scripts/check-alerts.sh` (stage `status` now; later stages in Task 2)
- Modify: `infra/backup/ge-backup.sh`, `infra/backup/ge-offsite.sh`, `infra/backup/Dockerfile` (copy the helper to `/usr/local/lib/ge-status.sh`), `infra/backup/entrypoint.sh` (export `BACKUP_DIR`-adjacent mount variables below into `backup.env`), `compose.yaml`, `.env.example`

**Interfaces:**
- Produces `ge_status_update <section> <key=value>...` in `ge-status.sh`: merges into `/backup/.status.json` atomically (write `.status.json.partial`, `mv`). Sections and fields exactly as the spec: `dump {lastOkAt,lastFile,bytes}`, `offsite {enabled,lastOkAt,lastError}`, `disk {backupFreeBytes,mediaFreeBytes,dataFreeBytes}`, plus top-level `generatedAt`. `lastFile` is a file name only. Disk sizes come from `df -Pk` on `$BACKUP_DIR`, `$MEDIA_DIR` and `$PGDATA_DIR` (new env, default `/pgdata`, a read-only mount of the Postgres data volume used only for `df`).
- Failure path: a failed run records `dump.lastError` or `offsite.lastError` (short message, no paths) and leaves `lastOkAt` untouched.

- [ ] **Step 1: Write the failing stage** `status` in `scripts/check-alerts.sh` (same `dc`/`fail`/`ok` helpers as `check-offsite.sh`): after `ge-backup`, `.status.json` parses (`jq` is not in the image: use `docker compose exec db-backup sh -c` with `grep`, or `jq` on the host via `docker compose exec -T db-backup cat`), `dump.lastFile` equals today's `YYYY-MM-DD.sql.gz`, `disk.*FreeBytes` are positive integers, the file contains no `/backup` or `/media` substring and no `PGPASSWORD`. Run `./scripts/check-alerts.sh status` — Expected: FAIL (no file).
- [ ] **Step 2: Implement `ge-status.sh`** (`ge_status_update`, atomic write, `umask 077`) and call it from `ge-backup.sh` (success and, via an `ERR`-style `trap` on exit, failure) and `ge-offsite.sh` (enabled flag always; ok and error). `ge-offsite` with the target unset writes `offsite.enabled=false`.
- [ ] **Step 3: Wire compose.** `db-backup` mounts the Postgres data volume read-only at `/pgdata` (check the postgres service volume name in `compose.yaml`) and sets `PGDATA_DIR`. Add `BACKUP_PATH` read-only mount at `/backup` to `api` and `STATUS_DIR: /backup` to its environment (api side is used in Task 4).
- [ ] **Step 4: Run** `docker compose up -d --build db-backup && ./scripts/check-alerts.sh status` — Expected: PASS. Also `./scripts/check-backup.sh` still passes.
- [ ] **Step 5: Commit** `#26: write a status file from the backup jobs`.

### Task 2: `ge-watch` alert job

**Files:**
- Create: `infra/backup/ge-watch.sh`
- Modify: `infra/backup/Dockerfile` (install `curl`; copy to `/usr/local/bin/ge-watch`), `infra/backup/entrypoint.sh` (hourly cron line `0 * * * *`; export `ALERT_*` into `backup.env`; log "alerts: disabled" when `ALERT_WEBHOOK_URL` is empty), `compose.yaml`, `.env.example`, `scripts/check-alerts.sh`, `.github/workflows/ci.yml`, `docs/WORKFLOW.md`

**Interfaces:**
- `ge-watch` (no arguments; reads env `ALERT_WEBHOOK_URL`, `ALERT_STALE_HOURS` default 30, `ALERT_NOW` optional epoch override for tests only): always writes `/backup/.alert-state` as `state=<one of the six>`, `since=<UTC ts of last state change>`, `sentState=<last state delivered>`, `sentAt=<UTC ts of last delivery>`. A missing or unparsable `.status.json` leaves the state unchanged and logs once. When the URL is empty it still writes `state`/`since` (the API uses them) but sends nothing.
- State precedence when several apply: `dump_failed`, `dump_stale`, `offsite_failed`, `offsite_stale`, `disk_low`, `ok`. Off-site checks apply only when `offsite.enabled` is true.
- Produces for Task 4: `.alert-state` is the single source of the `state` and `since` values.

- [ ] **Step 1: Write the failing stages** in `scripts/check-alerts.sh` using a throwaway receiver: a `busybox nc -l` loop or `python3 -m http.server` style container on the compose network that appends each request body to a file the script can read. Stages and assertions: `first-failure` (corrupt `dump.lastOkAt` to 40 h ago via `ALERT_NOW` or by editing the status file; one message, `state` is `dump_stale`); `no-repeat` (second run inside 24 h sends nothing); `reminder` (`sentAt` moved back 25 h: one more); `recovery` (state back to `ok`: exactly one message whose text says recovered); `disabled` (empty URL: nothing sent, `.alert-state` still written); `receiver-down` (receiver stopped: run fails delivery, `sentState` unchanged, next run with receiver up delivers once); `healthy-first-run` (no `.alert-state`, healthy status: nothing sent). Assert the URL never appears in `docker compose logs db-backup`. Run `./scripts/check-alerts.sh` — Expected: FAIL (`ge-watch` missing).
- [ ] **Step 2: Implement `ge-watch.sh`** per the interface, busybox-compatible (no bash arrays, `date -u -d` parsing via `date -D %Y-%m-%dT%H:%M:%SZ`), `disk_low` as `free < max(total/10, 5 GiB)` where total comes from the same `df -Pk` call (add `*TotalBytes` fields to `ge_status_update` in Task 1 if missing, and update that task's check).
- [ ] **Step 3: Wire** cron line, env passthrough, `.env.example` comments, CI step after `check-offsite.sh`, WORKFLOW.md row beside the off-site row.
- [ ] **Step 4: Run** `docker compose up -d --build db-backup && ./scripts/check-alerts.sh` — Expected: every stage prints ✓ and the final line "all checks passed".
- [ ] **Step 5: Commit** `#26: add the hourly backup alert job`.

### Task 3: Incremental encrypted media copy and restore

**Files:**
- Modify: `infra/backup/ge-offsite.sh`, `scripts/restore-offsite.sh`, `scripts/check-offsite.sh`

**Interfaces:**
- Destination layout: `YYYY-MM-DD.sql.gz.age` (unchanged), `objects/<sha256>.age`, `media-YYYY-MM-DD.manifest.age`. Manifest plaintext, one line per file, tab-separated: `<sha256>\t<size>\t<octal mode>\t<relative path>`; paths are relative to the media root, may contain spaces and unicode, and a newline in a name is rejected (logged, file skipped, run fails).
- `restore-offsite.sh <YYYY-MM-DD> --source <dir> --identity <file> --into <dir>` unchanged for the dump; for media it prefers `media-<day>.manifest.age` and falls back to `media-<day>.tar.age`. Rebuilds `<into>/media/` with modes; verifies each decrypted object's SHA-256 against the manifest and fails on mismatch.
- Retention: delete dumps and manifests older than `OFFSITE_RETENTION_DAYS`, then delete objects no remaining manifest references; legacy `media-*.tar.age` follow the same age rule.
- Object upload order: objects first (each `.partial`, verified, renamed), manifest last, so an interrupted run never leaves a manifest with a missing object.

- [ ] **Step 1: Extend `check-offsite.sh` (failing first)** for both `path` and `ssh` stages: first run uploads N objects; second run uploads 0 (count `objects/` and compare); adding a file uploads exactly 1; removing a file keeps its object until retention passes, then it is gone while objects of kept manifests remain; restoring an older day gives that day's tree byte for byte; a file with a space and a unicode name round-trips; an empty media dir yields an empty manifest and an empty restore; a hand-made legacy `media-<day>.tar.age` still restores; a tampered object makes restore fail; destination plaintext check still passes (no plaintext names in `objects/`). Run `./scripts/check-offsite.sh path` — Expected: FAIL.
- [ ] **Step 2: Rewrite the media part of `ge-offsite.sh`:** hash every file (`find -type f -print0` style loop safe for odd names, `sha256sum`), compare with a destination object listing (`ls`/`find` for `path`, one `ssh ls` for `ssh`), encrypt and upload only missing objects, build, encrypt and upload the manifest, then run retention. Keep `ge_status_update offsite` calls from Task 1 (record `lastError` on any failure).
- [ ] **Step 3: Update `restore-offsite.sh`** as the interface says.
- [ ] **Step 4: Run** `./scripts/check-offsite.sh` — Expected: all stages ✓. Run `./scripts/check-backup.sh` too.
- [ ] **Step 5: Commit** `#26: make the off-site media copy incremental`.

### Task 4: System health endpoint

**Files:**
- Create: `packages/contracts/src/schemas/system-health.ts` (+ export in `packages/contracts/src/index.ts`), `packages/contracts/src/schemas/system-health.test.ts`, `apps/server/src/platform/system-health/system-health.controller.ts`, `system-health.service.ts`, `system-health.service.test.ts`, `apps/server/test/platform/system-health.int.test.ts`
- Modify: `apps/server/src/platform/platform.module.ts`, `apps/server/src/config/env.ts` (+ `env.test.ts`; `STATUS_DIR`, default `/backup`), regenerated OpenAPI and `packages/api-client` via `pnpm api:generate`, the route-coverage list used by `apps/server/test/platform/staff-token-rejected.int.test.ts`

**Interfaces:**
- Contract `SystemHealthSchema`: `{ state: 'ok'|'dump_failed'|'dump_stale'|'offsite_failed'|'offsite_stale'|'disk_low'|'unknown'|'stale', since: string|null, generatedAt: string|null, dump: { lastOkAt: string|null, ageHours: number|null, bytes: number|null }, offsite: { enabled: boolean, lastOkAt: string|null, ageHours: number|null, lastError: string|null }, disk: { backup: DiskMeter, media: DiskMeter, data: DiskMeter } }` with `DiskMeter = { freeBytes: number, totalBytes: number, freePercent: number }`. Ages are computed on the server, never negative (clamp to 0), and no field contains a path.
- `SystemHealthService.read(now: Date): Promise<SystemHealth>`: reads `STATUS_DIR/.status.json` and `.alert-state`; missing status file → state `unknown`; status `generatedAt` older than 36 h → `stale`; otherwise the state from `.alert-state` (missing → derive nothing, return `unknown`). Malformed JSON → `unknown`, no throw.
- Route `GET /api/v1/platform/system-health`, `operationId: getSystemHealth`, `@PlatformRoute()`, responses 200 and 401.

- [ ] **Step 1: Write failing tests.** Contract test parses a sample and rejects a negative `freeBytes`. Service unit tests with a temp directory: missing file → `unknown`; fresh file with `.alert-state` `ok` → `ok` with computed `ageHours`; `generatedAt` 40 h old → `stale`; malformed JSON → `unknown`; future `lastOkAt` → `ageHours` 0; response JSON contains no `/` path segments from the fixture's directory. Integration test (key matrix in the style of `staff-token-rejected.int.test.ts`): platform token 200, staff token refused the same way as other `/platform` routes, no token 401.
- [ ] **Step 2: Run** `pnpm --filter @ge/contracts test && pnpm --filter @ge/server test` — Expected: FAIL (missing modules).
- [ ] **Step 3: Implement** the schema, service, controller (`@ApiTags('platform-system-health')`), module wiring and env, then `pnpm api:generate`.
- [ ] **Step 4: Run** `pnpm --filter @ge/contracts test && pnpm --filter @ge/server test && (cd apps/server && pnpm test:int) && pnpm api:check` — Expected: PASS. In compose, `docker compose up -d --build api` then `curl` through the proxy with a platform token returns the shape above.
- [ ] **Step 5: Commit** `#26: add the platform system health endpoint`.

### Task 5: Admin System page

**Files:**
- Create: `apps/admin/src/routes/system.tsx`, `apps/admin/src/routes/system.test.tsx`, `e2e/tests/system-health.spec.ts`
- Modify: `apps/admin/src/app/router.tsx` (add `systemRoute` under `authedRoute`), `apps/admin/src/layout/shell.tsx` (nav link beside Tenants), `packages/i18n/src/locales/{tr,en,es}/*` (keys under `admin.system.*` and `admin.nav.system`, all three locales, same placeholders), `docs/PARITY.md`

**Interfaces:**
- Consumes `useGetSystemHealth()` from `@ge/api-client` (Task 4), `StatusBadge` tone mapping `ok→ok`, `disk_low`/`*_stale`/`stale→warn`, `*_failed→err`, `unknown→warn`.
- Page shows: state badge and `since`, last dump and last off-site times via `toLocaleString()` (stored UTC), and three disk meters (`role="meter"` with `aria-valuenow` = used percent, label per disk). Off-site row reads "disabled" when `enabled` is false.

- [ ] **Step 1: Write failing tests** `system.test.tsx` (mock the hook the way `admin-flow.test.tsx` does): `ok` renders the ok badge and three meters with correct `aria-valuenow`; `dump_failed` renders the error tone and the error text; `unknown` renders the unknown message and no meters; `offsite.enabled=false` shows the disabled label; `totalBytes: 0` renders no `NaN`. `system-health.spec.ts`: sign in as the platform admin, open System, assert the badge and three meters are visible.
- [ ] **Step 2: Run** `pnpm --filter @ge/admin test` — Expected: FAIL.
- [ ] **Step 3: Implement** the route, nav link and locale keys (TR first, then EN, ES).
- [ ] **Step 4: Run** `pnpm --filter @ge/admin test && pnpm --filter @ge/i18n test && pnpm typecheck && pnpm lint` — Expected: PASS. Run the new e2e against the rebuilt stack. Take a screenshot via the visual config and compare it with the Tenants and Support pages (same card, spacing, badge look); note in `docs/PARITY.md` that the prototype has no System screen.
- [ ] **Step 5: Commit** `#26: add the admin System page`.

### Task 6: Docs and full gate

**Files:**
- Modify: `docs/RUNBOOK.md` (webhook setup and a test message, new off-site layout, System page, restore from a manifest, what each alert state means and what to do), `docs/PLAN.md` (slice 5a done, 5b pending), `docs/FLOWS.md` (alert and health flow), `docs/WORKFLOW.md`, `README.md`, `.env.example`

- [ ] **Step 1: Update the docs** listed above; every command in the RUNBOOK is copied from the check scripts or compose file.
- [ ] **Step 2: Full gate.** `pnpm lint`, `pnpm typecheck`, `pnpm test`, `npx prettier --check .`, `pnpm api:check`, `cd apps/server && pnpm test:int`, `./scripts/smoke-stack.sh`, `./scripts/check-backup.sh`, `./scripts/check-offsite.sh`, `./scripts/check-alerts.sh`, full e2e (raise `AUTH_RATE_LIMIT_MAX` temporarily, then restore), and `cd e2e && pnpm exec playwright test --config playwright.visual.config.ts`.
- [ ] **Step 3: Clean** `e2e/test-results`, `e2e/visual-output`, temp dirs; stop the stack if started for the gate; commit `#26: document slice 5a and finish the gate`.
- [ ] **Step 4:** Self-review the branch diff, list rulings and deferred minors, then ask for approval before any push, PR or merge. Start the 5b addendum only after 5a merges.

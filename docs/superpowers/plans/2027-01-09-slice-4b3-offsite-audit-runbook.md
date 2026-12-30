# Slice 4b-3 Off-site backups, PWA and locale audit tests, pilot runbook Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans (this project forbids subagents) to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Encrypted off-site copies of the database dump and media, audit tests for both PWAs and the locale files, and a pilot runbook.

**Architecture:** One `ge-offsite` shell script in the existing `db-backup` image (age + rsync + openssh), scheduled by the same cron container, with a `path` or `ssh` target chosen by `.env`. Audit tests are Vitest files that read build output and source, plus one Playwright check. No API, table or migration changes.

**Tech Stack:** POSIX sh on Alpine (`age`, `rsync`, `openssh-client`, `tar`), Docker Compose, Vitest 5, Playwright, vite-plugin-pwa output.

**Spec:** `docs/superpowers/specs/2027-01-09-slice-4b3-offsite-audit-runbook-design.md`

## Global Constraints

- Never S3 or any object store; media stays on the local mount.
- No private key, SSH key or passphrase in the repo, an image layer or a client bundle. Configuration from `.env` (template `.env.example`).
- Only the age public key (`OFFSITE_AGE_RECIPIENT`) lives on the server.
- Dates are UTC `YYYY-MM-DD`. A run reports success only if encryption, transfer and verification all succeeded.
- Docs in English under `docs/`; update PLAN, WORKFLOW and the README references in the same change.
- Commit subject `#24: <summary>`; last lines `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`, blank line, `AI-claude-sonnet-5-5`. No push/PR/merge without explicit user approval.

## Review Focus

- `OFFSITE_TARGET` unset: the container starts, logs that the job is disabled, healthcheck stays healthy (test in Task 3).
- No dump exists yet when the job runs: exit non-zero with a clear message, no empty file shipped (Task 3).
- Media root empty or missing file names with spaces/unicode: archive and restore round-trips them (Task 4).
- Destination unreachable or full: non-zero exit, no `.partial` file renamed to final (Task 4).
- A key used in `t()` with a template literal or variable: skipped, not a false failure (Task 1).

---

### Task 1: Locale audit rules

**Files:**
- Modify: `packages/i18n/src/setup/parity.test.ts`
- Create: `packages/i18n/src/setup/audit.ts` (pure helpers), `packages/i18n/src/setup/audit.test.ts`

**Interfaces:**
- Produces: `placeholders(value: string): string[]` (sorted unique `{{name}}` names), `findUndefinedKeys(sources: {file: string; text: string}[], definedKeys: Set<string>): {file: string; key: string}[]` (only literal `t('a.b')` / `t("a.b")` / `i18n.t(...)` first arguments; dynamic arguments skipped).

- [ ] **Step 1: Write failing tests** in `audit.test.ts`: `placeholders('Hi {{name}} {{ count }} {{name}}')` equals `['count','name']`; `findUndefinedKeys([{file:'a.tsx',text:"t('x.y') t(`x.${k}`) t(key)"}], new Set())` returns exactly `[{file:'a.tsx',key:'x.y'}]` and returns `[]` when the key is defined.
- [ ] **Step 2: Run** `cd packages/i18n && pnpm exec vitest run src/setup/audit.test.ts` — Expected: FAIL (module missing).
- [ ] **Step 3: Implement `audit.ts`** with the two functions above (regex on `\bt\(\s*(['"])([^'"`$]+)\1`).
- [ ] **Step 4: Extend `parity.test.ts`** with three tests: placeholders per key identical across tr/en/es; (empty values test already exists, keep); every literal `t()` key found under `apps/staff/src` and `apps/admin/src` (read with `node:fs`, skip `*.test.*`) exists in the flattened TR file. Resolve the app directories relative to the test file.
- [ ] **Step 5: Run** `pnpm --filter @ge/i18n test` — Expected: PASS. If real undefined keys appear, fix the source or add the missing key to all three locales (never ignore the rule).
- [ ] **Step 6: Commit** `#24: audit locale placeholders and used keys`.

### Task 2: PWA audit tests

**Files:**
- Create: `apps/staff/src/pwa.audit.test.ts`, `apps/admin/src/pwa.audit.test.ts`, `e2e/tests/pwa.spec.ts`
- Modify: `apps/staff/package.json`, `apps/admin/package.json` only if the audit needs a script (it reads `dist`; the test must fail with a clear "run build first" message if `dist` is missing, and Turbo's `test` task must depend on `build` for these two packages — check `turbo.json` and add `dependsOn: ["build"]` for `test` in the app packages if absent).

**Interfaces:**
- Consumes: `dist/manifest.webmanifest`, `dist/index.html`, `dist/sw.js` produced by vite-plugin-pwa.
- Produces: shared helper inside each test file (no new package): `readDist(name): string`.

- [ ] **Step 1: Write the staff audit test** asserting on `dist/manifest.webmanifest`: `name`, `short_name`, `id`, `scope === '/'`, `start_url === '/'`, `display === 'standalone'`, `theme_color`, `background_color`, icons with 192 and 512 sizes plus one `purpose: 'maskable'`, and each icon file exists in `dist`. Assert `dist/index.html` links the manifest and contains no inline `<script>` without `src`. Assert `dist/sw.js` exists, mentions `index.html` in its precache list, and contains no precache entry or route matching `/api/`.
- [ ] **Step 2: Write the admin audit test** with the same checks and `scope`/`start_url` equal to `/admin/`, and asserting the manifest `id` differs from staff's.
- [ ] **Step 3: Run** `pnpm turbo run build --filter=@ge/staff --filter=@ge/admin && pnpm --filter @ge/staff test && pnpm --filter @ge/admin test` — Expected: PASS. Mutation check: temporarily change a staff `scope` to `/x/` and confirm the test fails, then revert.
- [ ] **Step 4: Write `e2e/tests/pwa.spec.ts`** (desktop project only): GET `/manifest.webmanifest` and `/admin/manifest.webmanifest` return 200 with a manifest content type; for each of `/` and `/admin/` wait for `navigator.serviceWorker.ready` and assert the registration scope equals the app scope.
- [ ] **Step 5: Run** `cd e2e && pnpm exec playwright test pwa` against the stack — Expected: PASS.
- [ ] **Step 6: Commit** `#24: audit the staff and admin PWAs`.

### Task 3: `ge-offsite` job, image, compose and env

**Files:**
- Create: `infra/backup/ge-offsite.sh`
- Modify: `infra/backup/Dockerfile` (install `age rsync openssh-client tar`, copy script to `/usr/local/bin/ge-offsite`), `infra/backup/entrypoint.sh`, `compose.yaml`, `.env.example`

**Interfaces:**
- `ge-offsite` (no arguments; reads env) exit 0 on success, non-zero on any failure, one log line per outcome.
- Env contract exactly as in the spec table: `OFFSITE_TARGET` (`path|ssh`), `OFFSITE_PATH`, `OFFSITE_SSH_HOST`, `OFFSITE_SSH_USER`, `OFFSITE_SSH_PORT` (default 22), `OFFSITE_SSH_KEY_PATH`, `OFFSITE_SSH_KNOWN_HOSTS_PATH`, `OFFSITE_AGE_RECIPIENT`, `OFFSITE_RETENTION_DAYS` (default 30), `OFFSITE_SCHEDULE` (default `30 3 * * *`), plus `MEDIA_DIR` (container path of the media mount, `/media`).
- Produces destination files `YYYY-MM-DD.sql.gz.age` and `media-YYYY-MM-DD.tar.age`; writes `/backup/.offsite-last-ok` containing a UTC timestamp on success.

- [ ] **Step 1: Write the failing check first.** Add to `scripts/check-offsite.sh` (created fully in Task 4) a first stage "disabled job": with `OFFSITE_TARGET` unset, `docker compose exec db-backup ge-offsite` exits 0 printing "off-site backup disabled", and the container is healthy. Run `./scripts/check-offsite.sh disabled` — Expected: FAIL (`ge-offsite` not found).
- [ ] **Step 2: Implement `ge-offsite.sh`:** `set -eu`, `umask 077`; unset target prints "off-site backup disabled" and exits 0; validate required variables per target and that the recipient starts with `age1`; pick the newest `????-??-??.sql.gz` in `$BACKUP_DIR` (exit 1 with a clear message if none); `age -r "$OFFSITE_AGE_RECIPIENT"` the dump into a `.partial` name in a temp dir; `tar -C "$MEDIA_DIR" -cf - . | age -r …` into `media-$day.tar.age.partial` (an empty or missing media dir still yields a valid archive; if `$MEDIA_DIR` is unmounted exit 1); transfer both (`cp` then rename for `path`; `rsync --partial-dir` then a remote `mv` through ssh, or `rsync` to `.partial` names then `ssh mv`, for `ssh` with `-o StrictHostKeyChecking=yes -o BatchMode=yes -i key -o UserKnownHostsFile=…`); verify sizes (and `sha256sum` for `path`; rsync checksum for `ssh`, the spec's builder call); prune destination files matching the two patterns older than the retention (`find -mtime` for `path`, `ssh find … -delete` for `ssh`); write `/backup/.offsite-last-ok`.
- [ ] **Step 3: Wire it in.** `entrypoint.sh`: export the new variables into `/etc/goelectric/backup.env`, add the second crontab line only when `OFFSITE_TARGET` is set, log "off-site: disabled" otherwise. `compose.yaml` `db-backup`: pass the `OFFSITE_*` variables (all optional via `${VAR:-}`), mount `${MEDIA_PATH:-./.data/media}:/media:ro`, optional read-only mounts for the SSH key and known_hosts (use `${OFFSITE_SSH_KEY_PATH:-/dev/null}` style defaults so the stack starts without them), and extend the healthcheck: when `OFFSITE_TARGET` is set, fail if `/backup/.offsite-last-ok` is missing for more than 36 hours after container start or older than 36 hours. `.env.example`: document every variable with comments (no real values).
- [ ] **Step 4: Run** `docker compose config -q` (variables unset, then set to sample values) — Expected: valid both times. `docker compose up -d --build db-backup && ./scripts/check-offsite.sh disabled` — Expected: PASS.
- [ ] **Step 5: Commit** `#24: add the encrypted off-site backup job`.

### Task 4: Restore script, verification script and CI

**Files:**
- Create: `scripts/restore-offsite.sh`, `scripts/check-offsite.sh`, `infra/backup/test/sshd.compose.yaml` (throwaway sshd service for the check only, not part of the default stack)
- Modify: `.github/workflows/ci.yml`, `docs/WORKFLOW.md`

**Interfaces:**
- `scripts/restore-offsite.sh <YYYY-MM-DD> --identity <file> --into <dir>` decrypts `YYYY-MM-DD.sql.gz.age` to `<dir>/YYYY-MM-DD.sql.gz` and `media-YYYY-MM-DD.tar.age` into `<dir>/media/`; reads the destination from `--source <path>` (a directory) so it works for any copy of the destination; refuses an `--into` that is inside the live data paths from `.env`; exits non-zero on a wrong identity.
- `scripts/check-offsite.sh [stage]` stages: `disabled`, `path`, `ssh`, default all.

- [ ] **Step 1: Write the check stages (failing first):**
  - `path`: generate a throwaway key pair with `age-keygen` inside the `db-backup` container, set the recipient, point `OFFSITE_PATH` at a temp bind-mounted directory, plant media files (including a name with spaces and a unicode name), run `ge-offsite`; assert both `.age` files exist and no `*.sql.gz`/`*.tar` plaintext is at the destination; run `restore-offsite.sh`, load the dump into an empty database (same method as `check-backup.sh`, migrations count ≥ 1), compare the planted media bytes; assert a wrong identity fails; plant an expired file and assert it is pruned.
  - failure cases: stop writing (read-only destination) and assert non-zero exit with no final-named file created; run with no dump present and assert non-zero.
  - `ssh`: start the throwaway sshd service on the compose network with the test public key authorized, run `ge-offsite` with `OFFSITE_TARGET=ssh` and strict host key checking against the generated known_hosts, repeat the decrypt and restore assertions.
  Run `./scripts/check-offsite.sh path` — Expected: FAIL (restore script missing).
- [ ] **Step 2: Implement `restore-offsite.sh`** as specified, then re-run the stages until each passes. Fix defects in `ge-offsite.sh` found by the check (record them in the commit body).
- [ ] **Step 3: CI and docs.** Add `./scripts/check-offsite.sh` after `check-backup.sh` in `ci.yml`; add a WORKFLOW.md row for it beside the backup row.
- [ ] **Step 4: Run** `./scripts/check-backup.sh && ./scripts/check-offsite.sh` — Expected: both print their "all checks passed" line.
- [ ] **Step 5: Commit** `#24: verify and restore encrypted off-site backups`.

### Task 5: Runbook, docs and full gate

**Files:**
- Create: `docs/RUNBOOK.md`
- Modify: `docs/PLAN.md`, `docs/WORKFLOW.md`, `README.md` (link the runbook), `docs/PARITY.md` only if the parity run shows a change

- [ ] **Step 1: Write `docs/RUNBOOK.md`** with the sections listed in the spec. Every command must be copy-pasted from the check scripts or compose file, not invented. Include: generating the age identity off the server (`age-keygen`), storing two copies, SSH key and known_hosts setup, where `.offsite-last-ok` and logs are, a restore drill, key-loss consequence, upgrade/rollback, go-live checklist.
- [ ] **Step 2: Update PLAN.md:** add the 4b-3 coverage paragraph (audit tests, check scripts, runbook), mark slice 4 complete, state deferred items (incremental media sync, restic/borg, alerting). Fix the "Remaining in slice 4b" text.
- [ ] **Step 3: Full gate.** `pnpm lint`, `pnpm typecheck`, `pnpm test`, `npx prettier --check .`, `pnpm api:check`, `cd apps/server && pnpm test:int`, `./scripts/smoke-stack.sh`, `./scripts/check-backup.sh`, `./scripts/check-offsite.sh`, full e2e (raise `AUTH_RATE_LIMIT_MAX` temporarily, then restore), and `cd e2e && pnpm exec playwright test --config playwright.visual.config.ts`; compare `e2e/visual-output/parity` home and visit screens with the prototype.
- [ ] **Step 4: Clean** `e2e/test-results`, `e2e/visual-output`, temp dirs; commit `#24: add the pilot runbook and finish slice 4`.
- [ ] **Step 5:** Self-review the branch diff, report rulings and deferred minors, then ask for approval before any push, PR or merge.

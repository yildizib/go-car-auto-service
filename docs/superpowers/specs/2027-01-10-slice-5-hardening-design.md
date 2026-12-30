# Slice 5: hardening — design

Issue: #26. Slices 0 to 4 are complete; this slice hardens the pilot build. It is delivered as two PRs: **5a** (operations) and **5b** (quality audits). 5b gets its own short design addendum before it starts.

## Intent and why

The pilot runs on one server with one operator. Today a failed or stale backup is visible only to someone who runs `docker compose ps`, the media copy re-encrypts and re-sends every photo every night, and there is no screen that tells the platform admin the system is healthy. The accessibility, security and load behavior of the two PWAs has never been measured. This slice closes those gaps before real workshops depend on the system.

## Goals

- A failed or stale backup reaches the operator without anyone looking.
- The nightly off-site media copy sends only new files.
- The platform admin sees backup age and disk space in the admin PWA.
- Both PWAs are scanned for WCAG 2.1 AA problems; serious and critical findings are fixed.
- Security checks and a simulated working day run in CI or from a script, with explicit thresholds.

## Non-goals

- No SMTP or other mail infrastructure, no paging service.
- No S3 or any object store (media stays on the mounted disk; off-site targets stay `path` and `ssh`).
- No restic or borg: the existing `age` job keeps its shape.
- No tenant-facing health or backup screens; this is platform-only.
- No new product features and no schema migration for 5a.

## Anti-goals

- An alert that fires every hour for the same fault (alert fatigue).
- An off-site format that cannot be restored with `scripts/restore-offsite.sh` and the identity file alone.
- A health screen that exposes tenant data or host paths.

## Approaches considered

1. **Operations first (5a only).** Smallest; leaves audits for later.
2. **Quality audits only (5b only).** Finds problems but leaves backup reliability as is.
3. **Both, as 5a then 5b (chosen by the user).** Backup reliability closes first; audits ship as a separate PR so their findings do not block it.

## 5a design

### Status file (one producer)

`ge-backup` and `ge-offsite` write `/backup/.status.json` atomically (temp file, then rename) after every run, success or failure:

```json
{
  "generatedAt": "2027-01-10T03:35:00Z",
  "dump": { "lastOkAt": "...", "lastFile": "2027-01-10.sql.gz", "bytes": 123 },
  "offsite": { "enabled": true, "lastOkAt": "...", "lastError": null },
  "disk": { "backupFreeBytes": 0, "mediaFreeBytes": 0, "dataFreeBytes": 0 }
}
```

`disk` comes from `df -Pk` on the backup, media and Postgres data mounts. The file holds no paths and no secrets. The `api` service mounts `BACKUP_PATH` read-only at `/backup` to read it.

### Alerts (webhook only)

- Configuration in `.env`: `ALERT_WEBHOOK_URL` (empty disables alerts) and `ALERT_STALE_HOURS` (default 30 for the dump, 36 for off-site, matching the existing health check).
- A new `ge-watch` cron job runs hourly in `db-backup`, reads `.status.json`, and computes one of `ok`, `dump_failed`, `dump_stale`, `offsite_failed`, `offsite_stale`, `disk_low` (free space under 10% or 5 GiB, whichever is larger).
- State lives in `/backup/.alert-state`. A webhook is sent **only when the state changes**, plus a reminder every 24 hours while it stays bad, plus one `recovered` message when it returns to `ok`.
- Payload: `POST` JSON `{"text": "...", "state": "...", "since": "...", "host": "<hostname>"}`. `text` makes it work with Slack-compatible and Mattermost webhooks; any relay can forward it to email.
- Delivery uses `curl --fail --max-time 10`. A failed delivery is logged and retried on the next hour (the state is not marked as sent).
- The URL is a secret: it is read from `.env`, never logged, never written to the repository.

### Incremental encrypted media copy

The nightly tar is replaced by a content-addressed object store at the destination:

- `objects/<sha256-of-plaintext>.age` holds one encrypted media file. A file is uploaded only if its object is missing.
- `media-YYYY-MM-DD.manifest.age` is an encrypted list of `relative path, sha256, size, mode` for the whole tree on that day.
- Retention first deletes manifests older than `OFFSITE_RETENTION_DAYS`, then deletes objects that no remaining manifest references.
- Transfers keep the existing safety rules: `.partial` names, SHA-256 verification (over SSH too), then rename.
- `scripts/restore-offsite.sh` reads the manifest, decrypts each object and rebuilds `<into>/media/`. It still restores existing `media-YYYY-MM-DD.tar.age` copies, so nothing already off-site becomes unreadable.
- `scripts/check-offsite.sh` gains assertions: a second run uploads nothing new, a new file uploads one object, a removed file leaves its object until retention passes, restoring an older day gives that day's tree, a space and a unicode name survive.

### Platform health view

- `GET /api/v1/platform/system-health`, platform token only (a staff token gets the same refusal as every `/platform` route). It returns the status file's fields plus `state` from the alert logic, with ages computed on the server. No host paths are returned. If the file is missing or older than 36 hours the response says `unknown` or `stale`.
- Admin PWA: a **System** page (TR/EN/ES) showing the state badge, last dump and last off-site times (shown in the device's time zone, stored as UTC), and three disk meters.
- Contracts in `packages/contracts`, regenerated API client, and the route is added to the route-coverage list.

### Tests (5a)

- Shell checks in `scripts/check-alerts.sh` against a throwaway local webhook receiver: first failure sends once, no repeat inside 24 hours, reminder after, recovery sends once, disabled URL sends nothing, a down receiver retries next run.
- Extended `scripts/check-offsite.sh` as above; CI runs both.
- Server integration test for the endpoint (key matrix: platform token ok, staff token refused, no token `401`; missing, stale and fresh status file).
- Admin vitest for the System page; one e2e flow reading the page; visual check against the existing admin look (the prototype has no system screen, recorded in `docs/PARITY.md`).

## 5b outline (separate addendum before work starts)

- **Accessibility:** `@axe-core/playwright` scans every route of both PWAs at desktop and mobile widths for WCAG 2.1 AA; fail on serious and critical findings; fix them.
- **Security:** tests for cookie flags, response headers on `/` and `/admin/`, rate limits on sign-in and refresh, tenant-isolation spot checks through the HTTP layer, and a dependency audit (`pnpm audit`) with a recorded policy.
- **Load:** a script that runs a working day's mix (sign-in, intake, photo upload, visit reads) with a fixed number of concurrent users against the Compose stack, with p95 latency and error-rate thresholds written into the addendum.

## Calls made by the designer (not decided by the user)

- Webhook instead of SMTP: no mail secrets or relay to run; the user can route a webhook to email.
- Content-addressed objects keyed by plaintext SHA-256: lets the job skip files already stored. The cost is that someone with access to the destination can tell that two stored files are identical and how many files exist. File contents, names and sizes stay encrypted in the manifest and objects.
- Status file read by the api through a read-only mount, not an API call into `db-backup`: keeps one producer and no new network path.
- Thresholds (30 h, 36 h, 24 h reminders, 10% / 5 GiB disk) mirror the existing health check and are `.env`-tunable where noted.

## Left to the builder

- Exact JSON field names beyond the shape above, the busybox-compatible shell for `ge-watch`, and the layout of the System page within the admin shell.
- The throwaway webhook receiver used by `check-alerts.sh` (any tiny container or `nc` loop that fits CI).

## Acceptance

- `./scripts/check-alerts.sh`, `./scripts/check-offsite.sh`, `./scripts/check-backup.sh` and `./scripts/smoke-stack.sh` pass.
- `docs/RUNBOOK.md` documents the webhook, the new off-site layout, the System page and restoring from the manifest format; `docs/PLAN.md`, `docs/FLOWS.md`, `docs/WORKFLOW.md` and the README are updated in the same change.
- Full gate: lint, typecheck, test, prettier, `api:check`, server integration, e2e and visual parity.

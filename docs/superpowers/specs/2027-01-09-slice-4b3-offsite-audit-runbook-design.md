# Slice 4b-3 — Off-site backups, PWA and locale audit tests, pilot runbook: design

Status: draft for approval (issue #24). Parent spec: [PWA platform design](2026-12-29-pwa-platform-design.md), slice 4. Slices 4a, 4b-1 and 4b-2 are merged. This is the last part of slice 4.

## Intent

A pilot tenant will put real data into the system. Today the only copy of the data is a daily database dump on the same machine, and media is not backed up at all. PLAN.md already requires off-site encrypted backups of the database and media with tested restores. This slice closes that gap, adds audit tests for the two PWAs and the locale files, and writes the runbook an operator needs to install, run and restore the system.

## Goals

- A scheduled off-site job copies the newest database dump and the media tree to a second place, encrypted, so the second place never holds plaintext.
- The target is a setting: a local path (second disk or mounted drive) or an SSH host (rsync over SSH). The same script supports both.
- A restore check proves the encrypted copy can be decrypted and loaded, for both target kinds.
- Audit tests fail the build when a PWA manifest, service worker or locale file regresses.
- A runbook in `docs/` covers install, first tenant, daily checks, backup, restore and key loss.

## Non-goals

- Object stores of any kind (S3 and equivalents). Media stays on the locally mounted disk.
- Point-in-time recovery or WAL archiving (logical daily dumps stay).
- Provisioning the remote host, DNS, TLS issuance or monitoring and alerting services.
- Backup of `.env` secrets (the runbook says where the operator must keep them; the repository never holds them).

## Anti-goals

- A private key, SSH key or passphrase in the repository, an image layer or a client bundle.
- A backup run that reports success when the copy or encryption failed.
- Plaintext media or dumps on the off-site target.

## Constraints

- Authorization and tenancy are unchanged; this slice adds no API, table or migration.
- Configuration comes from `.env` (template `.env.example`); nothing machine specific is committed.
- Shell tools run in the existing `db-backup` image (Alpine); `age`, `rsync` and `openssh-client` are installed there.
- Encryption uses `age` with a recipient (public key) on the server. The private identity is never on the server; the operator stores it elsewhere. Restores supply it explicitly.
- Dates are UTC, as for the daily dump (`YYYY-MM-DD`).
- Strings stay in TR/EN/ES; the audit tests do not change UI copy.

## Design

### Off-site job

A new script `ge-offsite` in `infra/backup/`, scheduled by the same cron container as `ge-backup` (a second entry, `OFFSITE_SCHEDULE`, default `30 3 * * *`, after the dump).

Settings (all in `.env.example`, all optional; unset `OFFSITE_TARGET` disables the job and the container says so at start):

| Variable | Meaning |
|---|---|
| `OFFSITE_TARGET` | `path` or `ssh`. |
| `OFFSITE_PATH` | Destination directory (`path`), or the remote directory (`ssh`). |
| `OFFSITE_SSH_HOST`, `OFFSITE_SSH_USER`, `OFFSITE_SSH_PORT` | SSH destination (`ssh` only). |
| `OFFSITE_SSH_KEY_PATH`, `OFFSITE_SSH_KNOWN_HOSTS_PATH` | Host paths mounted read-only into the container; strict host key checking is always on. |
| `OFFSITE_AGE_RECIPIENT` | The `age1…` public key. Required when the job is enabled. |
| `OFFSITE_RETENTION_DAYS` | Encrypted dumps older than this are deleted at the destination (default 30). |

Per run:

1. Encrypt the latest `YYYY-MM-DD.sql.gz` to `YYYY-MM-DD.sql.gz.age` (a temporary `.partial` name, renamed after success).
2. Media: build a tar stream of the media root and encrypt it to `media-YYYY-MM-DD.tar.age`. The media tree is small at pilot scale, so a full archive per day is simpler and verifiable; incremental sync is deferred.
3. Transfer both files to the target (`cp` for `path`, `rsync -e ssh` for `ssh`) using the same partial-then-rename rule.
4. Verify the transfer by comparing size (and SHA-256 for `path`); exit non-zero on any failure so the container log and healthcheck show it.
5. Prune expired encrypted files at the destination.
6. Write the last success timestamp to `/backup/.offsite-last-ok`; the container healthcheck fails when it is older than 36 hours while the job is enabled.

The media root is mounted read-only into `db-backup` (`MEDIA_PATH`, same bind mount the API uses).

### Restore

`scripts/restore-offsite.sh <date> --identity <file> --into <dir>` decrypts the dump and the media archive from the configured target into a directory the operator names. It never writes into live data paths. Loading the dump into a database is a documented manual step (the runbook shows it).

### Verification script

`scripts/check-offsite.sh` extends the existing backup check style. It starts the stack with a throwaway `age` key pair and both target kinds (a second bind-mounted directory, and a local `sshd` container on the compose network for `ssh`), runs `ge-offsite`, then decrypts with the identity and proves: the dump restores into an empty database, the media archive lists the planted file with matching content, a wrong identity fails to decrypt, retention prunes an expired file, a failing transfer makes the job exit non-zero, and no file at the destination is plaintext. CI runs it next to `check-backup.sh`.

### PWA audit tests

A Vitest file per app (`apps/staff`, `apps/admin`) reads the production build output and asserts:

- the manifest has `name`, `short_name`, `id`, `scope`, `start_url`, `display: standalone`, theme and background colors, and icons of 192 and 512 pixels plus a maskable icon, each file present in `dist`;
- staff scope and start URL are `/`, admin scope and start URL are `/admin/`, and neither scope contains the other's service worker;
- the generated service worker exists, precaches the app shell, and never caches `/api/` routes (so tenant data cannot be served from a shared cache);
- `index.html` links the manifest and has no inline script (the CSP forbids it).

An e2e check (`e2e/tests/pwa.spec.ts`) loads both apps over the proxy and asserts the manifest is served with the right content type and a service worker registers for each scope.

### Locale audit tests

`packages/i18n/src/setup/parity.test.ts` already checks key parity. It is extended to:

- fail when interpolation placeholders (`{{name}}`) differ between TR, EN and ES for the same key;
- fail on empty strings;
- fail when a key used in `apps/staff` or `apps/admin` source through a literal `t('...')` call does not exist in the TR file (static scan; dynamic keys are skipped).

### Pilot runbook

`docs/RUNBOOK.md` (English). Sections: prerequisites, first install from `.env.example`, creating the first tenant, daily checks, how the backups work and where they land, setting up and rotating the `age` key and the SSH key, restoring (dump and media, with the commands), key loss and what it means, upgrade and rollback of the stack, and a pilot go-live checklist. Every command in it is the one the check scripts use, so it stays correct by construction.

## Approaches

1. **One script, two target kinds, `age` encryption (chosen).** One code path for `path` and `ssh`; the decision of which to use moves to configuration. Tested in CI with a local `sshd`.
2. **Separate scripts per target.** Less branching in each, but two code paths to keep correct and two verification suites.
3. **Encrypted restic or borg repository.** Deduplication and snapshots, but a new tool and repository format the pilot operator must learn, and the restore story becomes tool specific. Rejected for the pilot; a later slice may adopt it.

Encryption with `age` over GPG: single small binary, no keyring state, simple recipient model.

## Visual parity

This slice changes no screen. The parity audit (`playwright.visual.config.ts`) is still run once on the final branch to confirm the staff and admin screens still match `docs/pwa-prototype`, as agreed.

## Test plan

- `scripts/check-offsite.sh` as described above (both targets, wrong key, retention, failing transfer, no plaintext).
- Vitest PWA audits per app; Playwright `pwa.spec.ts`.
- Extended locale parity test, including a deliberately broken fixture proving each rule fails.
- `docker compose config` validation with the offsite variables unset (job disabled, stack starts) and set.
- Existing `check-backup.sh` stays green.

## Left to the builder (marked as calls)

- Exact cron wiring (second crontab line versus a wrapper), the healthcheck command shape, and file names inside the destination directory beyond those above.
- Whether the SHA-256 comparison for `ssh` runs through `ssh sha256sum` or is skipped in favor of rsync's checksum.

## Risks

- Media grows: the daily full archive becomes expensive. The setting `OFFSITE_MEDIA=off` is not provided on purpose; if archives become too large, the follow-up is incremental sync, tracked in PLAN.md as deferred.
- The operator loses the `age` identity: the off-site copy is unreadable. The runbook states this plainly and asks for two stored copies of the identity.

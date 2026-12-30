# Pilot runbook

How to install, operate, back up and restore Go Electric on one server. Every command here is taken from the compose file or from a script that CI runs (`smoke-stack.sh`, `check-backup.sh`, `check-offsite.sh`, `check-alerts.sh`). Values come from `.env` (template: `.env.example`); never commit `.env`.

## 1. Prerequisites

- A Linux host with Docker Engine and the Compose plugin.
- A DNS name pointing at the host, with ports 80 and 443 reachable (Let's Encrypt).
- A mounted physical disk for the data, for example `/mnt/data`, with `postgres`, `media` and `backup` directories. The media directory must be writable by uid 1000: `sudo chown -R 1000:1000 /mnt/data/media`.
- A second place for off-site copies: another disk, or a host reachable over SSH. It must not be the same disk as the data.
- About 1 GB of free memory for the OCR service plus room for Postgres.

## 2. First install

1. Clone the repository and copy the template: `cp .env.example .env`.
2. Edit `.env`:
   - `SITE_ADDRESS=app.example.com`, `HTTP_PORT=80`, `HTTPS_PORT=443`, `TLS_MODE=auto`, `COOKIE_SECURE=true`.
   - Replace every `change-me` value. Use `openssl rand -hex 32` for `POSTGRES_PASSWORD`, `DB_OWNER_PASSWORD`, `DB_APP_PASSWORD`, `JWT_SECRET`, `PLATFORM_JWT_SECRET` and `TOTP_ENCRYPTION_KEY` (the last one is exactly 64 hex characters). The two JWT secrets must differ.
   - `PGDATA_PATH=/mnt/data/postgres`, `MEDIA_PATH=/mnt/data/media`, `BACKUP_PATH=/mnt/data/backup`.
3. Start the stack: `docker compose up -d --build --wait`.
4. Check it: `./scripts/smoke-stack.sh https://app.example.com`.

Keep a copy of `.env` somewhere safe and off the server. Losing `TOTP_ENCRYPTION_KEY` locks every platform admin out of two-factor sign-in.

## 3. First platform admin and first tenant

1. Create the platform admin (the password is read from stdin, at least 10 characters):

   ```sh
   printf '%s\n' 'a-long-password' | docker compose run --rm -T api node dist/cli/create-platform-admin.js --login root
   ```

   The command prints an `otpauth://` URI and a base32 secret once. Add it to an authenticator app straight away; only an encrypted copy is stored.

2. Open `/admin/login`, sign in with the password and the 6-digit code.
3. Under **Provision**, create the tenant (name, first location, administrator login). The temporary password is shown once: hand it to the tenant administrator.
4. The tenant administrator signs in at `/login`, sets a new password, and adds locations, roles and users under **Team**.

## 4. Daily checks

- `docker compose ps`: every service is `healthy` (the proxy, api, postgres, ocr and db-backup have health checks).
- `ls -l <BACKUP_PATH>`: today's `YYYY-MM-DD.sql.gz` exists (the dump runs at `BACKUP_SCHEDULE`, UTC).
- When off-site is on: `<BACKUP_PATH>/.offsite-last-ok` is younger than 36 hours. The `db-backup` health check fails when it is older, so `docker compose ps` shows it as `unhealthy`.
- The admin **System** page (platform admin sign-in) shows the state badge, the last dump and off-site times and the three disk meters. Anything but a green badge needs a look (section 6a).
- `docker compose logs --since 24h db-backup`: look for `off-site:` and `alerts:` lines and failed dumps.

## 5. How backups work

| What                             | Where it lands                                                 | When                                    |
| -------------------------------- | -------------------------------------------------------------- | --------------------------------------- |
| Database dump `YYYY-MM-DD.sql.gz` | `BACKUP_PATH`, plain gzip, same disk as the data               | daily at `BACKUP_SCHEDULE`              |
| Retention of local dumps         | dumps older than `BACKUP_RETENTION_DAYS` (14) are deleted      | after each successful dump              |
| Off-site dump copy               | `YYYY-MM-DD.sql.gz.age`, encrypted with `age`                  | daily at `OFFSITE_SCHEDULE`             |
| Off-site media copy              | `objects/<sha256>.age` (one per distinct file) and `media-YYYY-MM-DD.manifest.age` | daily at `OFFSITE_SCHEDULE`             |
| Off-site retention               | files older than `OFFSITE_RETENTION_DAYS` (30) are deleted     | after each successful off-site run      |

Details of the off-site job:

- It encrypts on the server with the public key (`OFFSITE_AGE_RECIPIENT`). Only ciphertext ever reaches the destination.
- Transfers go to `.partial` names, are verified by SHA-256 (over SSH too) and only then renamed, so a half-written file never looks complete.
- With `OFFSITE_TARGET=ssh` the host key is pinned (`StrictHostKeyChecking=yes` with your known_hosts file) and the key is used in batch mode.
- With `OFFSITE_TARGET` unset the job is off and the container logs `off-site disabled`.
- Media is incremental: a file is encrypted and uploaded once, named after the SHA-256 of its content; each run uploads only the missing objects and then one encrypted manifest for the day (path, hash, size, mode). Retention removes expired manifests and then any object no kept manifest lists. Older `media-YYYY-MM-DD.tar.age` copies still restore. A file name that contains a newline or a tab fails the run.

Run a copy now: `docker compose exec db-backup ge-backup` (dump) and `docker compose exec db-backup ge-offsite` (off-site).

## 6. Set up off-site backup

### 6.1 Make the age key pair (once, on your own machine, not the server)

```sh
age-keygen -o identity.txt
```

It prints the public key (`age1...`). Put only that in `.env` as `OFFSITE_AGE_RECIPIENT`. Store `identity.txt` in two separate safe places (for example a password manager and an offline drive). **Without the identity file the off-site copies cannot be read, and nobody can recover it.**

### 6.2 Target: second disk (`path`)

```sh
OFFSITE_TARGET=path
OFFSITE_AGE_RECIPIENT=age1...
OFFSITE_DEST_PATH=/mnt/offsite
```

`OFFSITE_DEST_PATH` is the host directory; it is mounted at `OFFSITE_PATH` (default `/offsite`) in the container and must be writable by root in the container.

### 6.3 Target: another host over SSH (`ssh`)

1. On the server, create a dedicated key: `ssh-keygen -t ed25519 -N '' -f /root/.ssh/goelectric_backup`.
2. Add `goelectric_backup.pub` to the backup host user's `authorized_keys`.
3. Record the host key: `ssh-keyscan -p 22 backup.example.net > /root/.ssh/goelectric_known_hosts`. Compare its fingerprint with the host's own before you trust it.
4. Set in `.env`:

   ```sh
   OFFSITE_TARGET=ssh
   OFFSITE_AGE_RECIPIENT=age1...
   OFFSITE_SSH_HOST=backup.example.net
   OFFSITE_SSH_USER=goelectric
   OFFSITE_SSH_PORT=22
   OFFSITE_PATH=/home/goelectric/backups
   OFFSITE_SSH_KEY_PATH=/root/.ssh/goelectric_backup
   OFFSITE_SSH_KNOWN_HOSTS_PATH=/root/.ssh/goelectric_known_hosts
   ```

5. Apply: `docker compose up -d db-backup`, then run `docker compose exec db-backup ge-offsite` once and check the destination.

### 6.4 Rotation

- **age key:** make a new pair, change `OFFSITE_AGE_RECIPIENT`, `docker compose up -d db-backup`. Old files stay readable only with the old identity: keep it until they age out of retention.
- **SSH key:** make a new key, add its public half on the backup host, change `OFFSITE_SSH_KEY_PATH`, apply, run one off-site backup, then remove the old public key from the backup host.

## 6a. Alerts and the System page

Set `ALERT_WEBHOOK_URL` in `.env` (a Slack-compatible or Mattermost incoming webhook, or any relay that forwards to email), then `docker compose up -d db-backup`. The URL is a secret: it is never logged. The hourly `ge-watch` job posts `{"text","state","since","host"}` when the state changes, every 24 hours while it stays bad, and once when it recovers. Check it now with `docker compose exec db-backup ge-watch` (logs `alerts: state ok`). With no URL the state is still recorded and shown on the System page. Thresholds: `ALERT_STALE_HOURS` (30; the off-site copy gets 6 more) and `ALERT_DISK_MIN_BYTES` (5 GiB).

| State | Meaning | What to do |
| ----- | ------- | ---------- |
| `dump_failed` | the last `ge-backup` run failed | `docker compose logs db-backup`, fix the cause, run `docker compose exec db-backup ge-backup` |
| `dump_stale` | no good dump for 30 hours | check that `db-backup` is running and `BACKUP_SCHEDULE`, then run `ge-backup` |
| `offsite_failed` | the last `ge-offsite` run failed (the System page shows the reason) | check the destination disk or SSH host, then run `docker compose exec db-backup ge-offsite` |
| `offsite_stale` | no good off-site copy for 36 hours | same as above; also check `OFFSITE_SCHEDULE` |
| `disk_low` | free space on the backup, media or data disk is under 10% or 5 GiB | free space or grow the disk before the next dump |
| `unknown` / `stale` (System page only) | no status file yet, or it is older than 36 hours | the backup jobs are not running: `docker compose ps db-backup` |

## 6b. Quality checks (before a release)

- **Dependency audit.** `pnpm audit:prod` fails on any high or critical advisory in production dependencies. Fix it by upgrading; if there is no fix or the code path is never reached, add one line to `.github/audit-waivers.md`: `- <advisory id> | <reason> | review by YYYY-MM-DD`. The review date is at most 90 days away, and an expired waiver fails the build.
- **Load test.** With the stack up, `./scripts/check-load.sh full` runs 20 simulated users for five minutes (sign in, read visits, receive vehicles, upload photos) and exits non-zero when a limit in `docs/WORKFLOW.md` is crossed. It only talks to `localhost` unless `LOAD_ALLOW_REMOTE=1` is set; do not point it at the production host. It leaves its test tenant ("Load ...") and its visits in the database, because the platform has no tenant delete; run it on a stack you can throw away.
- **Accessibility.** The axe scan finds about a third of accessibility problems. Before a go-live also walk the staff app once with a screen reader (VoiceOver on the phone) and record anything odd as a follow-up issue.

## 7. Restore

### 7.1 Database from a local dump

Restore into an **empty** database; never over a live one.

```sh
docker compose exec -T postgres psql -U postgres -c 'CREATE DATABASE ge_restore'
gunzip -c <BACKUP_PATH>/2026-12-29.sql.gz | docker compose exec -T postgres psql -v ON_ERROR_STOP=1 -U postgres -d ge_restore
```

To replace the real database: stop the api (`docker compose stop api`), drop and recreate it, load the dump the same way, then `docker compose start api`.

### 7.2 Everything from an off-site copy

On the machine that holds the identity file, with the encrypted files in `<dir>` (the off-site path, or a copy fetched from the SSH host with `rsync`):

```sh
./scripts/restore-offsite.sh 2026-12-29 --source <dir> --identity identity.txt --into ./restore
```

This writes `./restore/2026-12-29.sql.gz` and `./restore/media/`, owned by the user who ran it. It restores the day's media from its manifest (each object is decrypted and its SHA-256 checked; a missing or altered object fails the restore) or, for older copies, from `media-2026-12-29.tar.age`. Empty directories are not restored. It refuses an `--into` that is inside, or contains, the live `PGDATA_PATH`, `MEDIA_PATH` or `BACKUP_PATH`, and a wrong identity makes it fail. Then:

1. Load the dump as in 7.1.
2. Copy the media back: `rsync -a ./restore/media/ <MEDIA_PATH>/`, then `sudo chown -R 1000:1000 <MEDIA_PATH>`.
3. `docker compose up -d` and run `./scripts/smoke-stack.sh`.

### 7.3 Prove it works

Run `./scripts/check-backup.sh` (local dump and restore) and `./scripts/check-offsite.sh` (encryption, restore, wrong key, retention; `path`, `ssh` or `disabled` stage) after any change to the backup setup. Restore into a scratch database at least once before go-live and note the date.

### 7.4 Key loss

- **Lost identity file:** existing `.age` files are unrecoverable. Make a new key pair now (6.4) so new copies are readable, and rely on the local dumps until the first new off-site run succeeds.
- **Lost `.env` secrets:** `POSTGRES_PASSWORD`, `DB_OWNER_PASSWORD` and `DB_APP_PASSWORD` can be reset in Postgres. A lost `TOTP_ENCRYPTION_KEY` cannot be recovered: recreate the platform admin with the CLI in section 3 under a new login.

## 8. Upgrade and rollback

1. Take a dump first: `docker compose exec db-backup ge-backup`.
2. `git pull`, then `docker compose up -d --build --wait`. The `migrate` service applies migrations on start.
3. `./scripts/smoke-stack.sh`.
4. Roll back: check out the previous tag, `docker compose up -d --build --wait`. If a migration already ran and the old version cannot use the schema, restore the dump from step 1 (7.1) instead.

## 9. Go-live checklist

- [ ] `.env` has no `change-me` value; `COOKIE_SECURE=true`; `TLS_MODE=auto`.
- [ ] Data, media and backup paths are on the mounted disk, and media is writable by uid 1000.
- [ ] `./scripts/smoke-stack.sh https://<domain>` passes.
- [ ] Platform admin created and its authenticator secret stored.
- [ ] Both PWAs install and open: staff at `/`, admin at `/admin/`.
- [ ] A dump exists and a test restore into a scratch database worked (date noted).
- [ ] Off-site backup enabled, `identity.txt` stored in two places off the server, and one successful run seen (`.offsite-last-ok` exists).
- [ ] A restore from the off-site copy worked with `restore-offsite.sh` (date noted).
- [ ] `.env` is copied off the server.
- [ ] The tenant administrator received the temporary password and changed it.

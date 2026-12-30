# Go Electric

**TR —** Go Electric, elektrikli otomobil ve hafif ticari araç servisleri için çok kiracılı (multi-tenant) bir SaaS'tır. Personel uygulaması randevu, araç kabul, iş emri, parça ve teslim süreçlerini yönetir; platform yönetim paneli kiracıları ve destek oturumlarını yönetir. İki istemci de kurulabilir PWA'dır ve aynı alan adında çalışır: personel `/`, platform yönetimi `/admin/`. Tüm iş verisi çevrimiçidir; cihazda iş verisi tutulmaz.

**EN —** Go Electric is a multi-tenant SaaS for electric car and van workshops. The staff app covers appointments, vehicle intake, work orders, parts, and handover; the platform admin app manages tenants and support sessions. Both clients are installable PWAs on the same domain: staff at `/`, platform admin at `/admin/`. All business data is online-only; nothing is stored on the device.

## Quick start

Requirements: Docker with Compose v2.

```sh
cp .env.example .env
docker compose up --build
```

Open <http://localhost:8080> (staff) and <http://localhost:8080/admin/> (platform admin). The API is at <http://localhost:8080/api/v1/health>. Only the `proxy` service is published to the host; the database, API, and OCR services are reachable only inside the Compose network.

### Development (hot reload)

```sh
docker compose -f compose.yaml -f compose.dev.yaml up --build
```

Same URLs; the PWAs run through Vite dev servers (HMR over the proxy) and the API in watch mode. The repository is bind-mounted, so edits on the host reload immediately. A one-shot `deps` service installs dependencies into named volumes and builds the shared `packages/*` first; after changing a shared package or the lockfile, run `docker compose -f compose.yaml -f compose.dev.yaml run --rm deps`. Still only `proxy` publishes ports. Service workers are not registered in dev mode; test PWA behaviour on the default (production) stack.

### Testing on a phone in the LAN

Service workers and camera access need HTTPS. Set `SITE_ADDRESS=https://<your-LAN-IP>` and `TLS_MODE=internal` in `.env`, restart, open `https://<your-LAN-IP>:8443` (the `HTTPS_PORT`), then trust Caddy's local root CA on the phone (`docker compose exec proxy cat /data/caddy/pki/authorities/local/root.crt`).

### Server

On the server set `SITE_ADDRESS` to the domain, `HTTP_PORT=80`, `HTTPS_PORT=443`, strong URL-safe passwords for the three `*_PASSWORD` values (e.g. `openssl rand -hex 32`; they are embedded in connection URLs), and `PGDATA_PATH`, `MEDIA_PATH`, `BACKUP_PATH` to directories on the mounted physical disk (`sudo chown -R 1000:1000 <MEDIA_PATH>`); uploaded photos live only there, up to `MEDIA_MAX_BYTES` (10 MB) each); also fresh `JWT_SECRET`, `PLATFORM_JWT_SECRET` (different) and `TOTP_ENCRYPTION_KEY` (`openssl rand -hex 32` each) and `COOKIE_SECURE=true`; then `docker compose up -d --build`. Caddy obtains certificates automatically. Update with `git pull && docker compose up -d --build`.

### OCR (intake scan)

The `ocr` service (`apps/ocr`) runs RapidOCR on ONNX Runtime with its models inside the image, so it never downloads anything at run time and works with no outbound network. Measured with the shipped image: about 683 MB on disk and about 140 MiB resident after a scan, so a 1 GB host is enough for it. The staff app offers a camera button on the plate, VIN and odometer fields; the result is only a proposal the user confirms. `OCR_ENABLED=false` turns the scan off (the fields stay manual) and `OCR_TIMEOUT_MS` (default 8000) limits the wait per scan. See `docs/FLOWS.md` F4.

### First platform admin

Platform admins sign in with a password and an authenticator-app code, and they are created only from the server. With the stack running:

```sh
printf '%s\n' 'a-long-password' | docker compose run --rm -T api node dist/cli/create-platform-admin.js --login root
```

The password is read from stdin (at least 10 characters; typed without echo when run from a terminal). The command prints an `otpauth://` URI and the base32 secret **once**: add it to an authenticator app straight away, because only an encrypted copy is stored. An existing login name makes the command exit with `login already exists`. Without Docker, run `pnpm --filter @ge/server build` and then `pnpm --filter @ge/server platform:create-admin -- --login root` with `DATABASE_URL`, `TOTP_ENCRYPTION_KEY` and the other variables from `.env` exported.

### Signing in (walkthrough)

1. Open `/admin/login`, enter the platform admin's login and password, then the 6-digit authenticator code.
2. Under **Provision**, create a tenant (name, first location, administrator login). The one-time temporary password is shown once: hand it to the tenant administrator.
3. The tenant administrator signs in at `/login`, sets a new password, and uses **Team** to add locations, roles and users; each new user also receives a one-time temporary password.
4. Users with several locations pick one after signing in and can switch it from the header.

The access token lives only in memory; a reload restores the session through the HttpOnly refresh cookie. The end-to-end flow is `e2e/tests/identity.spec.ts` (`pnpm --filter @ge/e2e test:e2e` against the running stack; it creates its own platform admin through the CLI).

**Support sessions (slice 4b-1).** Under **Support** a platform admin opens a time-boxed, read-only session for one tenant (reason of at least 10 characters, 5 to 240 minutes, at most three active at once). The session screen shows a banner with a live countdown and tabs for the tenant overview, locations, users, visits and audit. Every read is audited with the session id and shows up in the tenant's own audit view; after the session ends or expires every read is refused. The end-to-end flow is `e2e/tests/support-sessions.spec.ts`.

**Front desk (slice 2).** Staff with the matching permissions manage customers and vehicles (duplicate hints never block), book and reschedule appointments, receive a vehicle through a three-step intake wizard (customer, vehicle, drop-off details with an odometer reading or a reason), and browse visits and customer or vehicle history. Appointment times are stored as UTC instants and shown in the device's time zone. The end-to-end flow is `e2e/tests/front-desk.spec.ts`; it needs the stack rebuilt (`docker compose up -d --build`).

**Checklist templates (slice 3a).** Tenant administrators with `template.manage` use **Team → Templates** to create checklist templates with Turkish, English and Spanish titles and items plus an optional mileage threshold. A revision is a draft until published; publishing freezes it, and later changes start a new draft revision. Templates can be archived and restored. The end-to-end flow is `e2e/tests/templates.spec.ts` (rebuild the stack first with `docker compose up -d --build`).

**Operations (slice 3b).** On an open visit, staff with `operation.create` use the **Work** section of the visit detail to add a maintenance operation (a published template revision is copied; the template whose mileage threshold is nearest below the odometer reading is suggested; needs `checklist.apply`) or a free operation (title and note). Checklist items are `pending`, `done` or `not_applicable` (a reason is required); parts (name, optional code, quantity) can be added and voided, and operations can be voided. Everything keeps its actor and time and shows in the visit timeline; closed and canceled visits are read-only. To try it locally: rebuild with `docker compose up -d --build`, publish a template with a threshold under **Team → Templates**, receive a vehicle with an odometer reading above the threshold, and open the visit. The end-to-end flow is `e2e/tests/operations.spec.ts`.

**Closure and cancellation (slice 3c).** On the **Teslim / İptal** tab of an open visit at the active location, staff with `visit.close` hand the vehicle over and lock the visit (result summary and pickup name are required; pending checklist items require a reason), and staff with `visit.cancel` cancel it with a reason. Closed and canceled visits are read-only and the timeline records the event. The staff screens follow `docs/pwa-prototype` (sidebar shell, headings, tabs); the audit and its verdict are in `docs/PARITY.md`. To try it locally: rebuild with `docker compose up -d --build`, open a visit and use the last tab. The end-to-end flow is the closing part of `e2e/tests/operations.spec.ts`.

### Existing database without the `ge_platform` role

`infra/postgres/roles.sql` runs only when the database is first created. A database made before slice 1 either needs a re-init (`docker compose down`, then remove the `PGDATA_PATH` directory; the data is lost) or this snippet once, as the Postgres superuser, before the new migrations run:

```sql
CREATE ROLE ge_platform NOLOGIN NOSUPERUSER NOCREATEROLE NOCREATEDB NOBYPASSRLS;
GRANT ge_platform TO ge_app;
GRANT USAGE ON SCHEMA public TO ge_platform;
```

### Backups

The `db-backup` service dumps the database once a day (`BACKUP_SCHEDULE`, UTC) to `<BACKUP_PATH>/YYYY-MM-DD.sql.gz`, for example `2026-12-29.sql.gz`, and deletes dumps older than `BACKUP_RETENTION_DAYS`. Run one now with `docker compose exec db-backup ge-backup`; verify with `./scripts/check-backup.sh`. Encrypted off-site copies (`OFFSITE_TARGET`, see `.env.example`) and every restore step are in the [pilot runbook](docs/RUNBOOK.md); verify with `./scripts/check-offsite.sh`. Set `ALERT_WEBHOOK_URL` to get a message when a backup fails or goes stale (verify with `./scripts/check-alerts.sh`); the admin **System** page shows backup age and disk space.

Quality checks (slice 5b): `pnpm --filter @ge/e2e exec playwright test a11y.spec.ts security.spec.ts` scans every route with axe and checks headers and cookies against the running stack, `pnpm audit:prod` audits production dependencies, and `./scripts/check-load.sh` runs a scripted working day (see the [runbook](docs/RUNBOOK.md#6b-quality-checks-before-a-release)).

## Documentation

- [Product plan](docs/PLAN.md)
- [Screen flows](docs/FLOWS.md)
- [Database design](docs/ERD.md)
- [Development and release workflow](docs/WORKFLOW.md)
- [Pilot runbook](docs/RUNBOOK.md)
- [Technical design](docs/superpowers/specs/2026-12-29-pwa-platform-design.md)

## License

GNU Affero General Public License v3.0 or later (`AGPL-3.0-or-later`). See [LICENSE](LICENSE).

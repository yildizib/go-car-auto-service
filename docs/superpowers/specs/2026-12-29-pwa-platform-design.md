# Go Electric V1 — PWA clients and server: technical design

Date: 2026-12-29
Status: draft for user approval

Product behavior is already specified in [PLAN.md](../../PLAN.md), [FLOWS.md](../../FLOWS.md), and [ERD.md](../../ERD.md); the branch/release policy is in [WORKFLOW.md](../../WORKFLOW.md). This document does not repeat those rules. It fixes the **technology, repository shape, deployment topology, and cross-cutting mechanics** needed to build them, and records the decisions made on 2026-12-29 that change those documents. The HTML prototype in [`docs/pwa-prototype/`](../../pwa-prototype/) is the visual and navigation reference.

## 1. Intent

Go Electric is an online-only, multi-tenant service-management SaaS for EV workshops. Staff use it on phones in the workshop (intake, checklists, photos) and on desktops at reception (appointments, search, history). A small platform team provisions tenants and performs audited support reads. The goal of this design is a stack that one small team can build and operate on a single VPS for the pilot, without closing the path to multiple tenants, locations, and API instances.

## 2. Goals, non-goals, anti-goals

**Goals**
- Two installable PWAs — **staff** (mobile-first, responsive to desktop) and **platform admin** (desktop-first) — on **one domain**.
- One NestJS API serving both, with tenant isolation enforced by PostgreSQL RLS.
- Server-side OCR for plate, VIN, and odometer that never blocks manual entry.
- TR/EN/ES UI from day one of the UI work.

**Non-goals (V1)** — as listed in PLAN.md "Explicit V1 exclusions": no native/store apps, no offline data or local sync, no customer portal, inventory, pricing, invoicing, PDF, work board, or speech-to-text. Also: **no trash/restore feature** (see §10).

**Anti-goals** — the build has failed even if it "works" when:
- any query can read or write another tenant's rows (RLS bypassed, missing policy, or app role with `BYPASSRLS`);
- the staff app's service worker caches business data or serves stale API responses;
- OCR latency or failure ever prevents a user from typing the value manually;
- a staff session can call platform-admin endpoints, or a platform session can write tenant data;
- automatic timestamps come from the client clock.

## 3. Decisions made by the user (2026-12-29)

| Decision | Replaces in docs |
| --- | --- |
| Both clients are **PWAs**; React Native was considered for on-device OCR and rejected. | — (confirms PLAN.md) |
| **OCR runs server-side.** Expected added latency ~0.5–2 s; acceptable because the source photo is uploaded anyway. | — (confirms PLAN.md) |
| Both PWAs on the **same domain**: staff at `/`, platform admin at `/admin/`. No subdomain. | PLAN.md lines 11, 17; FLOWS.md F16; WORKFLOW.md §Versioning |
| ORM is **Drizzle**. | PLAN.md line 14 ("TypeORM") |
| The whole stack runs with **Docker Compose**, locally and on the server, with **a single exposed entry point** (the proxy). | — (adds to PLAN.md / WORKFLOW.md infrastructure) |
| Database files, media, and backups are **bind-mounted on the server's physical disk**; a **daily gzip'd dump** lands in `backup/YYYY-MM-DD.sql.gz`. Local uses the same layout under `./.data`. | PLAN.md storage/backup line (adds the local daily dump) |
| After every major task the UI is **visually checked against `docs/pwa-prototype`**. | — (adds to WORKFLOW.md gates) |
| License is **AGPL-3.0-or-later** (GNU Affero GPL v3 or any later version). | — (new) |

## 4. Approaches considered

**Client platform**
- *PWA (React + Vite)* — **chosen.** One codebase covers phone and desktop reception; no store distribution; matches PLAN.md.
- *React Native (Expo) for mobile + React PWA for desktop* — best camera/OCR UX (ML Kit / Apple Vision, live scanning), but two UIs, iOS distribution overhead, and contradicts the V1 exclusion of native apps. Rejected; revisit only if workshop connectivity proves poor.
- *Next.js* — SSR and server components add a second server layer that the separate NestJS API makes redundant. Rejected.

**Admin placement**
- *Separate subdomain* — browser-level origin isolation between staff and admin. Not chosen by the user.
- *Same domain, `/admin/` path* — **chosen.** One certificate, one proxy, no CORS. Loses origin isolation; compensated server-side (§7).

**ORM**
- *TypeORM* — native NestJS module, widely used; RLS session variables and composite FKs are awkward.
- *Drizzle* — **chosen.** SQL-close, strongly typed, explicit transactions make per-request `SET LOCAL` simple; migrations are reviewable SQL.

## 5. Stack

| Concern | Choice |
| --- | --- |
| Monorepo | pnpm workspaces + Turborepo |
| Language | TypeScript (strict) everywhere |
| Clients | React, Vite, `vite-plugin-pwa` (Workbox), TanStack Router, TanStack Query, Tailwind CSS + shadcn/ui (Radix), React Hook Form, i18next |
| Shared contracts | Zod schemas in `packages/contracts`, used by clients for form validation and by the server (via `nestjs-zod`) for request validation and OpenAPI generation |
| API client | Generated from the server's OpenAPI document (`orval`, TanStack Query hooks) into `packages/api-client` |
| Server | NestJS on the Fastify adapter, modular monolith (identity/tenant, customer-vehicle, appointment, visit, template, media, OCR, audit, platform) |
| Database | PostgreSQL 16+, Drizzle ORM + drizzle-kit migrations, RLS |
| Time | Temporal API (native if the Node version ships it, otherwise `@js-temporal/polyfill`) for zone/DST resolution on the server; `Intl` for client display |
| OCR | PaddleOCR in its own container, called over internal HTTP behind an `OcrPort` |
| Media | `StoragePort` with a local-filesystem adapter (mounted HDD); S3 adapter later |
| Reverse proxy | Caddy (automatic TLS) |
| Runtime | Docker Compose — the same `compose.yaml` locally and on the VPS (§7a); only the proxy is exposed |
| Tests | Vitest (unit, component with Testing Library), Testcontainers PostgreSQL (integration, RLS), Playwright (E2E, mobile + desktop viewports) |

## 6. Repository layout

```text
apps/
  staff/        Staff PWA (base "/")
  admin/        Platform admin PWA (Vite base "/admin/")
  server/       NestJS API (/api/v1)
  ocr/          PaddleOCR service (Dockerfile + thin HTTP wrapper)
packages/
  contracts/    Zod schemas, permission catalog keys, shared enums
  api-client/   Generated OpenAPI client + Query hooks
  ui/           Shared design tokens and shadcn-based components
  i18n/         TR/EN/ES resource files and helpers
  config/       Shared tsconfig, ESLint, Prettier, Tailwind preset
infra/
  Caddyfile, proxy Dockerfile (builds both PWAs), backup scripts
compose.yaml        Production-like stack; used as-is locally and on the server
compose.dev.yaml    Local hot-reload override
.env.example        All configuration knobs, safe local defaults
docs/           (existing)
```

**Source layout inside packages (user decision 2026-12-29).** No flat `src/`: files are grouped by responsibility, only entry files (`index.ts`, `main.ts(x)`) sit at the `src/` root, and tests live next to the file they test.

```text
packages/ui/src/          components/ (primitives)  features/ (composed widgets)  styles/  lib/  testing/  index.ts
packages/api-client/src/  client/ (fetcher)  generated/ (orval output)  index.ts
packages/contracts/src/   schemas/  index.ts
packages/i18n/src/        locales/<lng>/  setup/ (createI18n, locale constants)  index.ts
apps/staff|admin/src/     app/ (router, css)  layout/  pwa/  routes/  testing/  main.tsx
apps/server/src/          app/ (createApp, AppModule)  <feature>/ (config, db, health, openapi, …)  main.ts
```

New code follows the same rule: a new UI widget goes in `features/`, a new server feature gets its own folder.

## 7. Same-domain topology and isolation

```text
https://<domain>/            → apps/staff static build
https://<domain>/admin/      → apps/admin static build
https://<domain>/api/v1/     → NestJS (staff + tenant-admin endpoints)
https://<domain>/api/v1/platform/ → NestJS (platform endpoints only)
```

## 7a. Running with Docker Compose (local and server)

User requirement: the whole stack starts with Docker Compose, locally first, and installs the same way on the server. **Only one entry point is exposed: the Caddy proxy.** Postgres, API, and OCR publish no host ports and live on an internal network.

| Service | Role | Exposed |
| --- | --- | --- |
| `proxy` | Caddy; serves the built staff (`/`) and admin (`/admin/`) bundles and reverse-proxies `/api/` to `api` | **yes** — `${HTTP_PORT}` (and `${HTTPS_PORT}` on the server) |
| `api` | NestJS; scalable with `--scale api=N` | no |
| `migrate` | One-shot job: runs Drizzle migrations as the owner DB role, then exits | no |
| `ocr` | PaddleOCR HTTP service | no |
| `postgres` | PostgreSQL; data bind-mounted from `${PGDATA_PATH}`; init script creates the owner and app roles | no |
| `db-backup` | Same Postgres image + busybox cron: daily `pg_dump \| gzip` to `${BACKUP_PATH}/YYYY-MM-DD.sql.gz` (UTC date, e.g. `2026-12-29.sql.gz`), prunes dumps older than `${BACKUP_RETENTION_DAYS}` | no |

- Start order via `depends_on`: `postgres` healthy → `migrate` completed successfully → `api` healthy → `proxy`. Every long-running service has a healthcheck.
- Storage (user decision 2026-12-29): database files, media, and backups are **bind mounts of host paths**, so on the server they sit on the mounted physical disk: `${PGDATA_PATH}` → `/var/lib/postgresql`, `${MEDIA_PATH}` → `/data/media`, `${BACKUP_PATH}` → `/backup`. Locally the same layout lives under `./.data/{postgres,media,backup}` (git-ignored). Only Caddy's certificate state uses named volumes (`caddy_data`, `caddy_config`).
- Backups: `db-backup` runs `BACKUP_SCHEDULE` (cron, UTC; default `30 2 * * *`). Same-day re-runs replace that day's file atomically. Manual run: `docker compose exec db-backup ge-backup`. Restore into an empty database: `gunzip -c <BACKUP_PATH>/2026-12-29.sql.gz | docker compose exec -T postgres psql -v ON_ERROR_STOP=1 -U postgres -d <empty-db>`. `scripts/check-backup.sh` proves dump, naming, retention, and restore. Encrypted off-site copies remain Slice 4.
- The proxy image is multi-stage: it builds `apps/staff` and `apps/admin` and copies both static outputs into Caddy. The API image is multi-stage, non-root.
- Configuration lives only in `.env` (copied from `.env.example`). `SITE_ADDRESS` drives Caddy: `:80` inside the container by default locally, published on host port `${HTTP_PORT}` = 8080, so the app is at `http://localhost:8080` (no TLS; `localhost` is a secure context, so SWs and camera work), a real domain on the server (automatic Let's Encrypt on 80/443).
- **Local, production-like:** `cp .env.example .env && docker compose up --build` → open `http://localhost:8080` and `/admin/`.
- **Local, hot reload:** `docker compose -f compose.yaml -f compose.dev.yaml up`. The override swaps the static bundles for the two Vite dev servers and runs the API in watch mode with source mounts; Caddy still is the only entry point (HMR websockets go through it).
- **Phone on the LAN:** camera/SW need HTTPS off `localhost`; set `SITE_ADDRESS=https://<lan-ip>` with Caddy `tls internal` and trust Caddy's local root CA on the phone (documented in README).
- **Server:** clone the repo, `cp .env.example .env`, set `SITE_ADDRESS`, secrets, `PGDATA_PATH`/`MEDIA_PATH`/`BACKUP_PATH` (physical disk), then `docker compose up -d --build`. Updates: `git pull && docker compose up -d --build`. A container registry can replace on-server builds later.
- **Bootstrap:** `docker compose run --rm api node dist/cli.js platform:create-admin` creates the first platform admin (prints a TOTP enrolment URI). In dev, a `seed` command loads a demo tenant matching the prototype data.
- Debug DB access uses `docker compose exec postgres psql`; no DB port is published.

## 7b. Isolation on the shared origin

**PWA installability and service workers**
- Each app has its own manifest with distinct `id`, `name`, icons, `start_url`, and `scope` (`/` and `/admin/`).
- Staff SW is registered at `/sw.js`, scope `/`. Its navigation fallback **denylists `/admin/` and `/api/`**, and it has no runtime caching rule for `/api/`.
- Admin SW is registered at `/admin/sw.js`, scope `/admin/`; being the more specific scope, it controls admin pages.
- Both SWs precache only the versioned app shell. A new version prompts the user to reload; no silent stale shell beyond one navigation.

**Authentication**
- Staff and platform identities are separate tables (ERD) and separate auth endpoints (`/api/v1/auth/*` vs `/api/v1/platform/auth/*`).
- Access token: short-lived JWT (≈10 min) kept in memory only. Refresh token: opaque, hashed in `AUTH_SESSION` / `PLATFORM_SESSION`, sent as an `HttpOnly; Secure; SameSite=Strict` cookie with a **distinct name per identity** and `Path=/api/v1/auth/refresh` or `Path=/api/v1/platform/auth/refresh`. Refresh rotates the token.
- Platform login requires password + TOTP. Platform sessions are short (≈30 min idle, 8 h absolute); support-session start and tenant provisioning re-prompt TOTP.
- Server guards reject a staff token on any `/platform` route and a platform token on any tenant write route. Support reads use a dedicated read-only path tied to an active `SUPPORT_SESSION`, and every read writes an audit event.

**Browser hardening (compensating for shared origin)**
- Strict CSP on both apps: `default-src 'self'`, no inline scripts, `connect-src 'self'`, `img-src 'self' blob: data:`.
- `frame-ancestors 'none'` on both apps; `X-Content-Type-Options: nosniff`; `Referrer-Policy: same-origin`.
- No business data or tokens in `localStorage`/`IndexedDB`.
- Operational note in the runbook: platform admins should not use the staff app in the same browser profile.

## 8. Server mechanics

**Tenant context and RLS**
- The app connects as a non-owner role without `BYPASSRLS`. Migrations run as a separate owner role.
- Every authenticated tenant request runs inside one transaction opened by a request-scoped interceptor, which first executes `select set_config('app.tenant_id', $1, true)` and `set_config('app.user_id', ...)`, `set_config('app.request_id', ...)`. Repositories receive that transaction handle; no query runs outside it.
- Every tenant table has `ENABLE` + `FORCE ROW LEVEL SECURITY` and a policy `tenant_id = current_setting('app.tenant_id')::uuid`. Platform/global tables use a separate DB role and policies, reachable only from platform modules.
- Composite `(tenant_id, id)` foreign keys are declared with Drizzle's `foreignKey()`; RLS policies, triggers, and partial unique indexes (e.g., one open `VEHICLE_CUSTOMER` per vehicle, unique normalized VIN) live in hand-written SQL migrations alongside the generated ones.
- A CI test asserts every table with a `tenant_id` column has RLS enabled and forced.

**Atomic history**: each mutation use case writes the business change, the `RECORD_HISTORY` entry, and the `AUDIT_EVENT` in the same transaction; timestamps come from the server (`now()` inside the transaction or the server clock passed in), never from the request body.

**Concurrency**: mutable rows carry `version`; updates use `WHERE version = $n` and return `409 Conflict` on mismatch. Clients show a "record changed, reload" message.

**Appointments and time zones**: the client sends local date-time, zone ID, and UTC offset; the server validates zone = location zone, rejects nonexistent local times, uses the offset for repeated times, stores the UTC instant and zone snapshot (as PLAN.md specifies). Day lists convert the location-local day to a half-open UTC range on the server.

**Media**: uploads go to `POST /api/v1/media` (multipart), validated by type sniffing and size limit, stored under an opaque key via `StoragePort`, with metadata and SHA-256 in `MEDIA_ASSET`. Files are served only through an authorized API endpoint, never a public path. A reconciliation job removes files with no committed metadata.

**OCR**
- Flow: the client resizes (≈1280 px long edge, JPEG ≈0.8) and lets the user crop, uploads via the media endpoint, then calls `POST /api/v1/ocr { assetId, field: plate|vin|odometer }`.
- The server calls the OCR service with a timeout (≈3 s server-side); the client gives up after ≈4 s total. The response is a candidate (plus confidence) or "no result".
- The candidate is always shown for confirm/correct; the field stays editable while OCR runs. The confirmed outcome is stored in `INTAKE_CAPTURE` on save.
- On Android Chrome, the client may first try `BarcodeDetector` for VIN barcodes (instant, no server round-trip).
- OCR is enabled per deployment by configuration; when disabled, the camera button still attaches the photo and the user types the value.

## 9. Client mechanics

- **Staff app shell** follows the prototype: bottom nav on phones (Today, Appointments, Intake, Visits, History), left sidebar on desktop including admin sections when permitted, top bar with active location selector and language, ⌘K / search icon for global search across vehicles, customers, and visits.
- Navigation items and actions are hidden when the user lacks the permission (from the session's permission list), but the server remains the authority.
- Server state lives in TanStack Query; no client-side business store. Mutations invalidate affected queries. Offline: show a clear "no connection" banner; do not queue writes.
- Forms use the shared Zod schemas; server validation errors map back to fields.
- Camera input: `<input type="file" accept="image/*" capture="environment">` with file-picker fallback on desktop.
- All instants from the API are UTC and formatted with `Intl.DateTimeFormat` in the device zone; appointment screens additionally show the location's local time and zone label.
- i18n: UI strings via i18next with TR default; checklist template text comes from the API in all three languages; staff free text is shown as entered.

## 10. Resolved conflicts with existing material

- **`docs/go-electric-master-plan.md`** still describes Flutter clients and a separate platform desktop package. It is superseded by PLAN.md; add a superseded banner at the top pointing to PLAN.md (do not maintain it further).
- **Prototype "Trash" screen** (restore deleted records with VIN conflict check) contradicts the documented no-delete model (void/deactivate, append-only history). It is **out of V1**; the prototype is reference for layout, not scope.
- **Doc updates required before implementation starts** (same review): PLAN.md (Drizzle instead of TypeORM; `/admin/` path instead of subdomain), FLOWS.md F16 (same-domain `/admin/`), WORKFLOW.md (same domain, two bundles; quality-gate commands once they exist).

## 11. Delivery slices

These follow PLAN.md's implementation order; each slice is shippable and testable on its own.

0. **Foundation** — monorepo, shared config, CI (typecheck, lint, unit, build), the full Compose stack of §7a (proxy, api with `/api/v1/health`, migrate, postgres; `ocr` as a stub until slice 4) starting with one command, empty staff and admin PWAs that install and pass the manifest/SW check at `/` and `/admin/`, root `README.md` and `AGENTS.md`, doc updates from §10.
1. **Identity and tenancy** — schema for tenant/identity/roles/permissions/sessions, RLS, staff login with temporary-password change, tenant/location selection, permission guard, last-admin protection, platform login with TOTP and tenant provisioning, two-tenant isolation tests.
2. **Front desk** — customer/vehicle search and create (person/organization, history of associations), appointments with zone handling, intake with handovers, visit list and detail, history view.
3. **Service work** — templates and revisions, maintenance and free operations, checklist items, parts, media upload/void, closure and cancellation, timeline, audit view, amendments.
4. **OCR, locales, pilot** — OCR service and confirm flow, full TR/EN/ES coverage, support sessions with audited reads, backup/restore runbook and test, pilot deployment.

Acceptance criteria are those listed in PLAN.md "Implementation order and acceptance", plus: from a clean clone, `cp .env.example .env && docker compose up --build` brings up a working stack and `docker compose ps` shows a published port only on `proxy`; staff SW never intercepts `/admin/` or `/api/`; a staff token is rejected on every `/platform` route; OCR timeout falls back to manual entry without losing typed input.

## 12. Left to the builder

- Exact library versions, lint rules, and folder conventions inside each app.
- Component-level visual design, as long as it follows the prototype's navigation and layout.
- PaddleOCR model choice and the plate/VIN/odometer post-processing rules (regex normalization, VIN check digit).
- Rate limits, upload size limit, and token lifetimes within the ranges above.
- Whether E2E tests run against Compose or a dedicated test stack.
- Node and PostgreSQL minor versions; VPS sizing (note: PaddleOCR on CPU needs roughly 1.5–2 GB RAM — record the minimum in the runbook in slice 4).

## 13. Calls made by the designer (not explicitly decided by the user)

React + Vite toolchain details (TanStack, Tailwind/shadcn, i18next); Zod contracts shared via `nestjs-zod`; Fastify adapter; Caddy as proxy; PaddleOCR self-hosted behind `OcrPort`; JWT-in-memory + rotating HttpOnly refresh cookie; one `compose.yaml` for local and server plus a dev override; first platform admin via CLI; master plan marked superseded; Trash excluded from V1.

Slice 1 detail (sessions, platform admin sign-in, RLS policies, F14 team screens) is specified in `2026-12-30-slice-1-identity-tenancy-design.md`; where the two differ, the slice design is the later decision.

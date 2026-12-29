# Slice 0 — Foundation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task (the user does not allow subagents). Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A pnpm/Turborepo monorepo whose full stack (Caddy proxy, NestJS API with DB health, migration job, Postgres with RLS-ready roles, OCR stub, two installable PWAs at `/` and `/admin/`) starts with one `docker compose up` locally and on a server, exposing only the proxy.

**Architecture:** Static staff and admin PWA bundles are built into the Caddy image; Caddy routes `/api/*` to the NestJS (Fastify) API on an internal network. Postgres is initialized with separate owner and app roles; a one-shot `migrate` service applies Drizzle migrations as the owner before the API starts. Shared Zod contracts generate OpenAPI, from which a typed TanStack Query client is generated and committed.

**Tech Stack:** Node 26, pnpm 11, Turborepo, TypeScript strict, React 19, Vite, vite-plugin-pwa, TanStack Router/Query, Tailwind CSS v4, i18next, NestJS 11 + Fastify, nestjs-zod, Drizzle ORM + drizzle-kit + `pg`, PostgreSQL 18, Python 3.13 + FastAPI (OCR stub), Caddy 2, Docker Compose, Vitest, Testcontainers, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-29-pwa-platform-design.md` (product rules: `docs/PLAN.md`, `docs/FLOWS.md`, `docs/ERD.md`, `docs/WORKFLOW.md`).

## Global Constraints

- Only the `proxy` service publishes host ports. `postgres`, `api`, `migrate`, `ocr` publish none.
- Staff app: base `/`, manifest `id: "/"`, `scope: "/"`, SW at `/sw.js`. Admin app: base `/admin/`, `id: "/admin/"`, `scope: "/admin/"`, SW at `/admin/sw.js`.
- Staff SW `navigateFallbackDenylist: [/^\/admin\//, /^\/api\//]`; no runtime caching rule for `/api/` in either SW. SWs precache only the built shell.
- SW registration is an external file (`injectRegister: 'script'`), never inline — CSP forbids inline scripts.
- API prefix `/api/v1`. Platform routes later live under `/api/v1/platform`.
- The app DB role (`ge_app`) is not a table owner and has `NOBYPASSRLS`; migrations run as `ge_owner`.
- No business data or tokens in `localStorage` / `IndexedDB`.
- Default UI locale `tr`; supported `tr`, `en`, `es`.
- All configuration via `.env` (from `.env.example`); no secrets in the repo or client bundles.
- Detailed docs in English under `docs/`; root prose files only `README.md` and `AGENTS.md`.
- Containers run as non-root where the image allows it (`api`, `migrate`, `ocr`).
- License: **AGPL-3.0-or-later** (user decision 2026-12-29). Root `LICENSE` holds the unmodified AGPLv3 text; every `package.json` and `pyproject.toml` declares `AGPL-3.0-or-later`.
- Source layout (user decision 2026-12-29): no flat `src/`. Each package groups files by responsibility in sub-folders; only entry files (`index.ts`, `main.ts(x)`) sit at the `src/` root. Tests live next to the file they test.
- Storage (user decision 2026-12-29): Postgres data, media, and backups are host bind mounts (`PGDATA_PATH`, `MEDIA_PATH`, `BACKUP_PATH`) — the physical disk on the server, `./.data/{postgres,media,backup}` locally. Daily dump file name: `YYYY-MM-DD.sql.gz` (UTC; e.g. `2026-12-29.sql.gz`).
- Visual parity (user decision 2026-12-29): after every major task that renders UI, run `pnpm --filter @ge/e2e test:visual`, look at the prototype/app screenshots side by side, and ledger `Task N: visual: <same|similar|differs: …>`. A "differs" verdict is fixed before the task is complete.
- Commits/branches only with the user's authorization (WORKFLOW.md). Work on branch `codex/feature/foundation` created from `develop`.

## Review Focus

1. **Staff SW hijacking admin or API paths** — after visiting `/`, loading `/admin/` must be controlled by `/admin/sw.js`, and `/api/v1/health` must never be served from cache. → Task 9 Playwright tests.
2. **Stale shell after a deploy** — `index.html`, `sw.js`, and `manifest.webmanifest` of both apps must be `Cache-Control: no-cache`; hashed assets `immutable`. → Task 8 smoke checks.
3. **App DB role can bypass RLS or owns tables** — `ge_app` must have `rolbypassrls = false` and own no relation in `public`. → Task 4 integration test.
4. **Extra ports exposed** — `docker compose ps` must show published ports on `proxy` only. → Task 8 smoke check.
5. **DB down** — `/api/v1/health` must answer `503` with `db: "down"` (not hang or 500), and the staff shell must show a "service unavailable" state instead of a blank page. → Task 3 unit test, Task 6 component test.

---

### Task 1: Documentation alignment and root files

**Files:**
- Modify: `docs/PLAN.md` (lines 11, 14, 17), `docs/FLOWS.md` (F16, line 208), `docs/WORKFLOW.md` (line 15)
- Modify: `docs/go-electric-master-plan.md` (prepend banner)
- Create: `README.md`, `AGENTS.md`

- [ ] **Step 1:** In `PLAN.md`, replace "on its own subdomain" (line 11) with "on the same domain under `/admin/`"; replace "TypeScript/NestJS/TypeORM/PostgreSQL" (line 14) with "TypeScript/NestJS/Drizzle/PostgreSQL"; in line 17 replace "on its own subdomain" with "under `/admin/` on the same domain". Add a bullet after line 16: "Run the whole stack with Docker Compose locally and on the server; only the reverse proxy is exposed."
- [ ] **Step 2:** In `FLOWS.md` F16 replace "(own subdomain, manifest, build, and auth path)" with "(served under `/admin/` on the same domain, with its own manifest, build, service-worker scope, and auth path)". In `WORKFLOW.md` line 15 replace "(different subdomains, manifests, and bundles)" with "(same domain: staff at `/`, admin at `/admin/`; separate manifests, service-worker scopes, and bundles)".
- [ ] **Step 3:** Prepend to `go-electric-master-plan.md`:
  `> **Superseded.** This Turkish draft describes an earlier Flutter-based plan. The current plan is [PLAN.md](PLAN.md) and the technical design is [superpowers/specs/2026-12-29-pwa-platform-design.md](superpowers/specs/2026-12-29-pwa-platform-design.md). Do not update this file.`
- [ ] **Step 4:** Write `README.md`: product summary (TR + EN, ~5 lines each), quick start (`cp .env.example .env && docker compose up --build`, open `http://localhost:8080` and `http://localhost:8080/admin/`), dev mode command (Task 10), LAN-phone HTTPS note (Task 8), links to `docs/PLAN.md`, `FLOWS.md`, `ERD.md`, `WORKFLOW.md`, and the design spec.
- [ ] **Step 5:** Write `AGENTS.md` with the rules from master plan §5 last bullet (read `docs/PLAN.md` and relevant docs first; keep detailed docs in English under `docs/`; update related docs together; no access outside the project without permission; no secrets or personal paths in remote artifacts; run relevant checks; no branch/commit/push/PR/merge/tag/deploy/publish unless the user asks), plus: "Never spawn subagents; work sequentially."
- [ ] **Step 6: Verify:** `grep -rn -i "subdomain\|typeorm" docs/PLAN.md docs/FLOWS.md docs/WORKFLOW.md` → no output.
- [ ] **Step 7: Commit** `docs: align plan with same-domain PWAs, Drizzle, and Compose`.

### Task 2: Monorepo skeleton and shared config

**Files:**
- Create: `package.json`, `pnpm-workspace.yaml`, `turbo.json`, `.nvmrc` (`26`), `.npmrc` (`engine-strict=true`), `.editorconfig`, `.prettierrc.json`, `.prettierignore`
- Create: `packages/config/package.json` (`@ge/config`), `packages/config/tsconfig.base.json`, `packages/config/tsconfig.react.json`, `packages/config/tsconfig.node.json`, `packages/config/eslint.config.js`

**Interfaces:**
- Produces: workspace packages named `@ge/*`; every package exposes scripts `typecheck`, `lint`, `test`, `build` (where applicable); root scripts `pnpm typecheck|lint|test|build|format:check` run `turbo run <task>`.

- [ ] **Step 1:** Root `package.json`: `"private": true`, `"packageManager": "pnpm@11.20.0"`, `"engines": { "node": ">=26" }`, devDependencies `turbo`, `typescript`, `prettier`, `eslint`. `pnpm-workspace.yaml`: `packages: ["apps/*", "packages/*"]`.
- [ ] **Step 2:** `turbo.json` tasks: `build` (`dependsOn: ["^build"]`, outputs `dist/**`), `typecheck` (`dependsOn: ["^build"]`), `lint`, `test` (`dependsOn: ["^build"]`), `test:int` (`cache: false`), `dev` (`persistent: true`, `cache: false`).
- [ ] **Step 3:** `tsconfig.base.json`: `strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `module`/`moduleResolution` `NodeNext` (node) or `Bundler` (react variant), `target ES2023`, `verbatimModuleSyntax`. ESLint flat config: `typescript-eslint` recommended-type-checked + `eslint-plugin-react-hooks` for React packages.
- [ ] **Step 4: Verify:** `pnpm install && pnpm typecheck && pnpm lint && pnpm format:check` → all exit 0 (no packages with code yet besides config).
- [ ] **Step 5: Commit** `chore: add pnpm/turbo monorepo skeleton and shared config`.

### Task 3: Contracts package and API health endpoint

**Files:**
- Create: `packages/contracts/{package.json,tsconfig.json,src/index.ts,src/health.ts,src/health.test.ts}`
- Create: `apps/server/{package.json,tsconfig.json,nest-cli.json,vitest.config.ts}`
- Create: `apps/server/src/main.ts`, `src/app.module.ts`, `src/config/env.ts`, `src/config/env.test.ts`, `src/db/client.ts`, `src/db/db.module.ts`, `src/health/health.controller.ts`, `src/health/health.service.ts`, `src/health/health.service.test.ts`, `src/openapi/emit.ts`

**Interfaces:**
- Produces (`@ge/contracts`): `HealthResponseSchema = z.object({ status: z.enum(['ok','degraded']), db: z.enum(['up','down']), version: z.string() })`, `type HealthResponse`.
- Produces (server):
  - `loadEnv(source: Record<string, string | undefined> = process.env): Env` with `Env = { DATABASE_URL: string; PORT: number /* default 3000 */; APP_VERSION: string /* default "0.0.0" */; OCR_URL: string /* default "http://ocr:8000" */ }`; throws a readable error listing missing keys.
  - `createDb(url: string): { db: NodePgDatabase; pool: Pool }` (pool `max: 10`, `connectionTimeoutMillis: 2000`).
  - DI token `DB` (`Symbol('DB')`) provided by `DbModule`, value `NodePgDatabase`.
  - `HealthService.check(): Promise<{ httpStatus: 200 | 503; body: HealthResponse }>`; DB probe `select 1` with a 1500 ms timeout.
  - `GET /api/v1/health` → status from `check()`; documented with the contract schema.
  - `createApp(): Promise<NestFastifyApplication>` exported from `main.ts` (global prefix `api/v1`, `ZodValidationPipe`, Swagger document via `nestjs-zod` `cleanupOpenApiDoc`); `main.ts` only listens when run directly, on `0.0.0.0:${PORT}`.
  - `pnpm --filter @ge/server openapi:emit` writes `packages/api-client/openapi.json` (pretty JSON) without connecting to the DB.

- [ ] **Step 1: Write failing tests**
  - `health.test.ts`: `HealthResponseSchema.parse({status:'ok',db:'up',version:'0.1.0'})` succeeds; `{status:'ok',db:'maybe'}` throws.
  - `env.test.ts`: `loadEnv({DATABASE_URL:'postgres://x'})` → `PORT === 3000`, `APP_VERSION === '0.0.0'`; `loadEnv({})` throws with message containing `DATABASE_URL`.
  - `health.service.test.ts` (fake db object): probe resolves → `{httpStatus:200, body:{status:'ok', db:'up', version:'1.2.3'}}`; probe rejects → `{httpStatus:503, body:{status:'degraded', db:'down', ...}}`; probe never resolves → returns 503 within 2000 ms (use fake timers).
- [ ] **Step 2: Run:** `pnpm --filter @ge/contracts test && pnpm --filter @ge/server test` → FAIL (modules missing).
- [ ] **Step 3: Implement** the interfaces above. Vitest for Nest uses `unplugin-swc` (decorator metadata). Server deps: `@nestjs/core`, `@nestjs/common`, `@nestjs/platform-fastify`, `@nestjs/swagger`, `nestjs-zod`, `zod`, `drizzle-orm`, `pg`.
- [ ] **Step 4: Run** the same command → PASS. Then `pnpm --filter @ge/server openapi:emit` → `packages/api-client/openapi.json` contains path `/api/v1/health`.
- [ ] **Step 5: Commit** `feat(server): add contracts package and /api/v1/health`.

### Task 4: Database roles, Drizzle migrations, RLS guard

**Files:**
- Create: `infra/postgres/roles.sql`, `infra/postgres/init/01-roles.sh`
- Create: `apps/server/drizzle.config.ts`, `apps/server/src/db/schema/index.ts` (empty export, schema lands in slice 1), `apps/server/src/db/migrate.ts`, `apps/server/drizzle/0000_baseline.sql` (via `drizzle-kit generate --custom --name baseline`)
- Create: `apps/server/test/support/postgres.ts`, `apps/server/test/db/roles.int.test.ts`, `apps/server/test/db/rls-guard.int.test.ts`, `apps/server/test/health.int.test.ts`, `apps/server/vitest.int.config.ts`

**Interfaces:**
- Consumes: `createDb`, `createApp` (Task 3).
- Produces:
  - Roles: `ge_owner` (LOGIN, owns database `goelectric`), `ge_app` (LOGIN, `NOBYPASSRLS`, `NOSUPERUSER`). `roles.sql` uses psql vars `:'owner_password'`, `:'app_password'`; `01-roles.sh` runs it with `DB_OWNER_PASSWORD`, `DB_APP_PASSWORD`.
  - `0000_baseline.sql`: `REVOKE CREATE ON SCHEMA public FROM PUBLIC; GRANT USAGE ON SCHEMA public TO ge_app; ALTER DEFAULT PRIVILEGES FOR ROLE ge_owner IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO ge_app; ALTER DEFAULT PRIVILEGES FOR ROLE ge_owner IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO ge_app;`
  - `runMigrations(url: string): Promise<void>` in `migrate.ts` (drizzle `migrate()` from `drizzle-orm/node-postgres/migrator`, folder `drizzle/`); executable as `node dist/db/migrate.js` reading `MIGRATION_DATABASE_URL`.
  - Test helper `startPostgres(): Promise<{ ownerUrl: string; appUrl: string; stop(): Promise<void> }>` — Testcontainers `postgres:18-alpine`, copies `roles.sql` in and runs it via `psql -v` exec, then `runMigrations(ownerUrl)`.
  - Script `test:int` runs `vitest.int.config.ts` (`*.int.test.ts`).

- [ ] **Step 1: Write failing tests**
  - `roles.int.test.ts`: as `ge_app`, `select rolbypassrls, rolsuper from pg_roles where rolname = current_user` → `{rolbypassrls:false, rolsuper:false}`; `select count(*) from pg_class c join pg_roles r on r.oid=c.relowner where c.relnamespace='public'::regnamespace and r.rolname='ge_app'` → `0`; `create table x(id int)` as `ge_app` rejects with permission denied.
  - `rls-guard.int.test.ts`: query returns zero rows —
    ```sql
    select c.relname from pg_class c
    join pg_attribute a on a.attrelid = c.oid and a.attname = 'tenant_id' and not a.attisdropped
    where c.relkind in ('r','p') and c.relnamespace = 'public'::regnamespace
      and not (c.relrowsecurity and c.relforcerowsecurity);
    ```
    plus a self-check: after creating a temp table `t(tenant_id uuid)` as owner without RLS, the same query returns `['t']` (then drop it).
  - `health.int.test.ts`: `createApp()` with `DATABASE_URL=appUrl`, `inject GET /api/v1/health` → 200, body `db:'up'`; after `stop()` of the container → 503, `db:'down'`.
- [ ] **Step 2: Run:** `pnpm --filter @ge/server test:int` → FAIL.
- [ ] **Step 3: Implement** the files listed above.
- [ ] **Step 4: Run:** `pnpm --filter @ge/server test:int` → PASS (Docker must be running).
- [ ] **Step 5: Commit** `feat(server): add DB roles, Drizzle baseline migration, RLS guard test`.

### Task 5: Generated API client, i18n, UI tokens

**Files:**
- Create: `packages/api-client/{package.json,orval.config.ts,openapi.json,src/index.ts,src/fetcher.ts,src/generated/**}`, `scripts/check-api-client.sh`
- Create: `packages/i18n/{package.json,src/index.ts,src/locales/tr/common.json,src/locales/en/common.json,src/locales/es/common.json,src/parity.test.ts}`
- Create: `packages/ui/{package.json,src/theme.css,src/admin-theme.css,src/button.tsx,src/status-badge.tsx,src/index.ts,src/status-badge.test.tsx}`

**Interfaces:**
- Produces (`@ge/api-client`): generated `useGetHealth()` (TanStack Query hook) and `getHealth()`; custom fetcher `geFetch<T>(url, init)` — same-origin relative URLs, `credentials: 'include'`, throws `ApiError { status: number; body: unknown }` on non-2xx **except** it returns the parsed body for `503` health responses. Root script `pnpm api:generate` = `openapi:emit` + `orval`; `pnpm api:check` regenerates and fails if `git diff --exit-code packages/api-client` is non-empty.
- Produces (`@ge/i18n`): `createI18n(lng?: 'tr'|'en'|'es'): i18n` (fallback `tr`, namespace `common`); `SUPPORTED_LOCALES = ['tr','en','es'] as const`. Keys used in slice 0: `app.staffTitle`, `app.adminTitle`, `status.ok`, `status.unavailable`, `status.checking`, `language.label`.
- Produces (`@ge/ui`): `theme.css` (Tailwind v4 `@theme` with the prototype's staff tokens: `--color-bg #f4f6f3`, `--color-surface #ffffff`, `--color-surface-soft #f0f4ee`, `--color-ink #11211b`, `--color-ink-2 #384c43`, `--color-muted #65766e`, `--color-line #dde4dc`, `--color-brand #0e3b2e`, `--color-brand-2 #175443`, `--color-accent #d4f766`, `--color-accent-ink #133123`, ok/warn/err/info bg+ink pairs from `docs/pwa-prototype/styles.css`, `--radius-lg 16px`, `--radius-md 10px`); `admin-theme.css` overriding with the `body.theme-admin` values (`--color-bg #f3f5f9`, `--color-brand #132238`, `--color-accent #5fa8ff`, `--color-accent-ink #0a1f38`, etc.); `Button` (shadcn style, variants `accent|soft|ghost`); `StatusBadge({ tone: 'ok'|'warn'|'err'|'info', children })`.

- [ ] **Step 1: Write failing tests**
  - `parity.test.ts`: the flattened key sets of `tr`, `en`, `es` `common.json` are identical and no value is empty.
  - `status-badge.test.tsx`: `<StatusBadge tone="err">X</StatusBadge>` renders text `X` with `data-tone="err"`.
- [ ] **Step 2: Run:** `pnpm --filter @ge/i18n test && pnpm --filter @ge/ui test` → FAIL.
- [ ] **Step 3: Implement** the three packages; run `pnpm api:generate` and commit the generated output.
- [ ] **Step 4: Run:** tests → PASS; `pnpm api:check` → exit 0.
- [ ] **Step 5: Commit** `feat: add generated api-client, i18n, and ui token packages`.

### Task 6: Staff PWA shell

**Files:**
- Create: `apps/staff/{package.json,index.html,vite.config.ts,vitest.config.ts,tsconfig.json,public/logo.svg,pwa-assets.config.ts}`
- Create: `apps/staff/src/{main.tsx,router.tsx,routes/root.tsx,routes/index.tsx,components/HealthIndicator.tsx,components/HealthIndicator.test.tsx,components/LanguageSwitcher.tsx,app.css}`
- Create: `scripts/check-pwa.mjs`

**Interfaces:**
- Consumes: `useGetHealth` (Task 5), `createI18n`, `@ge/ui` theme + components.
- Produces:
  - Built `dist/` with `index.html`, `manifest.webmanifest` (`id "/"`, `scope "/"`, `start_url "/"`, `name "Go Electric Servis"`, `short_name "Go Electric"`, `display "standalone"`, `theme_color "#0e3b2e"`, `background_color "#f4f6f3"`, icons 192 and 512 PNG + maskable 512), `sw.js`, `registerSW.js`.
  - `vite.config.ts`: `VitePWA({ registerType: 'prompt', injectRegister: 'script', workbox: { globPatterns: ['**/*.{js,css,html,svg,png,woff2}'], navigateFallback: 'index.html', navigateFallbackDenylist: [/^\/admin\//, /^\/api\//], runtimeCaching: [] } })`. Dev server `host: true`, `port: 5173`, `strictPort: true`, `server.hmr.clientPort` from env `VITE_HMR_CLIENT_PORT` (used behind Caddy in Task 10).
  - `node scripts/check-pwa.mjs <distDir> <scope> [--deny /^\/admin\//,/^\/api\//]` exits 0 when: manifest `id`, `scope`, `start_url` equal `<scope>`; icons include `192x192` and `512x512`; `sw.js` exists; every `--deny` literal appears in `sw.js`; `index.html` contains no inline `<script>` without `src`. Exits 1 with a message per failed check.
- Behavior: root layout with header (title `app.staffTitle`, `LanguageSwitcher` TR/EN/ES persisting the choice in a cookie `ge_lang`, not localStorage) and `HealthIndicator` (`status.checking` while loading; `StatusBadge tone="ok"` + `status.ok` when `db === 'up'`; full-width `role="alert"` banner with `status.unavailable` when the request fails or `db === 'down'`). A "new version available — reload" toast when the SW signals `needRefresh`.

- [ ] **Step 1: Write failing tests** (`HealthIndicator.test.tsx`, fetch stubbed with `vi.stubGlobal`): `{db:'up'}` → text "Hazır" (`status.ok` TR value); 503 `{db:'down'}` → `getByRole('alert')` contains `status.unavailable` TR value; network error → same alert.
- [ ] **Step 2: Run:** `pnpm --filter @ge/staff test` → FAIL.
- [ ] **Step 3: Implement.** Generate icons with `@vite-pwa/assets-generator` (`minimal-2023` preset) from `public/logo.svg` (accent `#d4f766` "↯" on brand `#0e3b2e`).
- [ ] **Step 4: Run:** `pnpm --filter @ge/staff test` → PASS; `pnpm --filter @ge/staff build && node scripts/check-pwa.mjs apps/staff/dist / --deny '/^\/admin\//,/^\/api\//'` → exit 0.
- [ ] **Step 5: Commit** `feat(staff): add installable staff PWA shell`.

### Task 7: Admin PWA shell

**Files:**
- Create: `apps/admin/` mirroring Task 6 (`package.json`, `index.html`, `vite.config.ts`, `vitest.config.ts`, `tsconfig.json`, `public/logo.svg`, `pwa-assets.config.ts`, `src/main.tsx`, `src/router.tsx`, `src/routes/root.tsx`, `src/routes/index.tsx`, `src/components/HealthIndicator.test.tsx`)

**Interfaces:**
- Consumes: Task 5 packages; reuse Task 6's `HealthIndicator`/`LanguageSwitcher` by moving them into `@ge/ui` (`packages/ui/src/health-indicator.tsx`, `language-switcher.tsx`) in this task, keeping Task 6's test passing from its new location.
- Produces: `vite.config.ts` with `base: '/admin/'`, dev port `5174`; manifest `id "/admin/"`, `scope "/admin/"`, `start_url "/admin/"`, `name "Go Electric Platform"`, `theme_color "#132238"`, `background_color "#f3f5f9"`; SW `/admin/sw.js` with `navigateFallback: 'index.html'`, `navigateFallbackDenylist: [/^\/api\//]`, `runtimeCaching: []`; `<body class="theme-admin">` importing `admin-theme.css`; router `basepath: '/admin'`.

- [ ] **Step 1: Write failing test:** admin `HealthIndicator.test.tsx` — renders title `app.adminTitle` and the ok badge with `{db:'up'}`.
- [ ] **Step 2: Run:** `pnpm --filter @ge/admin test` → FAIL.
- [ ] **Step 3: Implement** (icon: `#0a1f38` shield glyph on `#5fa8ff`).
- [ ] **Step 4: Run:** `pnpm test` (all packages) → PASS; `pnpm --filter @ge/admin build && node scripts/check-pwa.mjs apps/admin/dist /admin/ --deny '/^\/api\//'` → exit 0.
- [ ] **Step 5: Commit** `feat(admin): add installable platform admin PWA shell at /admin/`.

### Task 8: Docker images, Caddy, Compose stack, OCR stub

**Files:**
- Create: `apps/server/Dockerfile`, `.dockerignore`
- Create: `apps/ocr/{Dockerfile,pyproject.toml,app/main.py,tests/test_main.py}`
- Create: `infra/proxy/Dockerfile`, `infra/caddy/Caddyfile`, `infra/caddy/tls/auto.caddy` (empty), `infra/caddy/tls/internal.caddy` (`tls internal`)
- Create: `compose.yaml`, `.env.example`, `scripts/smoke-stack.sh`

**Interfaces:**
- Consumes: `/api/v1/health`, `node dist/db/migrate.js`, both PWA builds.
- Produces:
  - OCR stub: `GET /health` → `{"status":"ok"}`; `POST /ocr` (JSON `{assetId, field}`) → `{"candidate": null, "confidence": null}`; uvicorn on `0.0.0.0:8000`, user `app`.
  - Server image: multi-stage on `node:26-alpine` using `pnpm deploy --filter @ge/server --prod`; runs as `node`; default `CMD ["node","dist/main.js"]`; healthcheck `node -e "fetch('http://127.0.0.1:3000/api/v1/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"`.
  - Proxy image: stage 1 `node:26-alpine` builds `@ge/staff` and `@ge/admin`; stage 2 `caddy:2-alpine` copies them to `/srv/staff` and `/srv/admin`, plus `infra/caddy/`.
  - Caddyfile (site address `{$SITE_ADDRESS}`, `import tls/{$TLS_MODE}.caddy`):
    - `redir /admin /admin/ 308`
    - `handle /api/*` → `reverse_proxy { dynamic a api 3000 }`
    - `handle /admin/*` → `root * /srv`, `try_files {path} /admin/index.html`, `file_server`
    - `handle` → `root * /srv/staff`, `try_files {path} /index.html`, `file_server`
    - headers on all responses: `Content-Security-Policy "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; connect-src 'self'; manifest-src 'self'; worker-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'"`, `X-Content-Type-Options nosniff`, `Referrer-Policy same-origin`, `-Server`
    - `Cache-Control "no-cache"` for paths matching `*/index.html`, `*/sw.js`, `*/registerSW.js`, `*/manifest.webmanifest`, and SPA fallbacks; `Cache-Control "public, max-age=31536000, immutable"` for `/assets/*` and `/admin/assets/*`.
  - `compose.yaml` services and config:
    - `postgres`: `postgres:18-alpine`, env `POSTGRES_PASSWORD`, `POSTGRES_DB=goelectric`, `DB_OWNER_PASSWORD`, `DB_APP_PASSWORD`; volume `pgdata:/var/lib/postgresql`; `./infra/postgres/init:/docker-entrypoint-initdb.d:ro` and `roles.sql`; healthcheck `pg_isready -U postgres -d goelectric`.
    - `migrate`: server image, `command: ["node","dist/db/migrate.js"]`, env `MIGRATION_DATABASE_URL=postgres://ge_owner:${DB_OWNER_PASSWORD}@postgres:5432/goelectric`, `restart: "no"`, depends on `postgres: service_healthy`.
    - `api`: server image, env `DATABASE_URL=postgres://ge_app:${DB_APP_PASSWORD}@postgres:5432/goelectric`, `APP_VERSION`, `OCR_URL=http://ocr:8000`; volume `${MEDIA_PATH}:/data/media`; depends on `migrate: service_completed_successfully`, `ocr: service_healthy`; `restart: unless-stopped`.
    - `ocr`: build `apps/ocr`, healthcheck via python urllib on `/health`.
    - `proxy`: build `infra/proxy/Dockerfile`; `ports: ["${HTTP_PORT}:80", "${HTTPS_PORT}:443"]`; env `SITE_ADDRESS`, `TLS_MODE`; volumes `caddy_data:/data`, `caddy_config:/config`; depends on `api: service_healthy`.
    - Networks: `internal` (all), and `edge` (proxy only, default bridge). No other service has `ports`.
  - `.env.example` (commented): `SITE_ADDRESS=:80`, `TLS_MODE=auto`, `HTTP_PORT=8080`, `HTTPS_PORT=8443`, `POSTGRES_PASSWORD=change-me-superuser`, `DB_OWNER_PASSWORD=change-me-owner`, `DB_APP_PASSWORD=change-me-app`, `MEDIA_PATH=./.data/media`, `APP_VERSION=0.0.0`. Comments explain server values (`SITE_ADDRESS=app.example.com`, `HTTP_PORT=80`, `HTTPS_PORT=443`) and LAN phone testing (`SITE_ADDRESS=https://192.168.x.y`, `TLS_MODE=internal`, trust the root CA from `docker compose exec proxy cat /data/caddy/pki/authorities/local/root.crt`).
  - `scripts/smoke-stack.sh [base_url=http://localhost:8080]` exits non-zero on the first failure, checking: `/api/v1/health` → 200 with `"db":"up"`; `/` and `/admin/` → 200 HTML; `/admin` → 308 to `/admin/`; `/manifest.webmanifest` has `"id":"/"` and `/admin/manifest.webmanifest` has `"id":"/admin/"`; `Cache-Control: no-cache` on `/`, `/sw.js`, `/admin/`, `/admin/sw.js`; CSP header contains `frame-ancestors 'none'`; `/admin/some/deep/route` returns the admin `index.html`; `docker compose ps --format json` shows non-empty `Publishers` only for `proxy`.

- [ ] **Step 1: Write failing test** `apps/ocr/tests/test_main.py` (FastAPI `TestClient`): `/health` → 200 `{"status":"ok"}`; `POST /ocr {"assetId":"a","field":"plate"}` → `{"candidate":null,"confidence":null}`; invalid `field` → 422.
- [ ] **Step 2: Run:** `cd apps/ocr && uv run pytest` → FAIL.
- [ ] **Step 3: Implement** the OCR stub, Dockerfiles, Caddyfile, `compose.yaml`, `.env.example`, smoke script.
- [ ] **Step 4: Run:** `uv run pytest` → PASS; then `cp .env.example .env && docker compose up -d --build --wait && ./scripts/smoke-stack.sh` → all checks pass. `docker compose down` (keep volumes).
- [ ] **Step 5: Run** `docker compose run --rm migrate` a second time → exits 0 (migrations idempotent).
- [ ] **Step 6: Commit** `feat(infra): run full stack with docker compose behind a single Caddy entry point`.

### Task 9: End-to-end PWA checks

**Files:**
- Create: `e2e/{package.json,playwright.config.ts,tests/pwa.spec.ts}` (workspace package `@ge/e2e`)

**Interfaces:**
- Consumes: the running Compose stack from Task 8 at `E2E_BASE_URL` (default `http://localhost:8080`).
- Produces: `pnpm --filter @ge/e2e test` runs Chromium projects `mobile` (Pixel 7) and `desktop` (1280×800).

- [ ] **Step 1: Write tests** in `pwa.spec.ts`:
  - `staff shell loads and reports healthy`: `/` shows the TR staff title and the ok badge.
  - `language switch persists`: choose EN, reload → EN title.
  - `staff SW does not control admin`: load `/`, wait for `navigator.serviceWorker.ready`, then `goto('/admin/')`, wait for ready → `navigator.serviceWorker.controller.scriptURL` ends with `/admin/sw.js`.
  - `api is never served from SW cache`: with the staff SW active, `page.context().setOffline(true)`, `fetch('/api/v1/health')` from the page rejects (not a cached 200).
  - `admin shell at /admin/ deep link`: `goto('/admin/tenants')` renders the admin shell (router not-found inside the admin app, not the staff app).
- [ ] **Step 2: Run** with the stack up: `pnpm --filter @ge/e2e test` → PASS on both projects.
- [ ] **Step 3: Commit** `test(e2e): verify PWA scopes, SW isolation, and shells`.

### Task 10: Local hot-reload override

**Files:**
- Create: `compose.dev.yaml`, `infra/caddy/Caddyfile.dev`, `apps/server/Dockerfile.dev`, `infra/node-dev.Dockerfile`
- Modify: `README.md` (dev section)

**Interfaces:**
- Produces: `docker compose -f compose.yaml -f compose.dev.yaml up --build` where:
  - `staff-dev` / `admin-dev`: `node:26-alpine` with the repo bind-mounted, `pnpm --filter @ge/staff dev` / `@ge/admin dev`; env `VITE_HMR_CLIENT_PORT=${HTTP_PORT}`; no `ports`; named volume for `node_modules`.
  - `api`: overridden to `pnpm --filter @ge/server start:dev` (Nest watch) with source bind mount.
  - `proxy`: plain `caddy:2-alpine` with `Caddyfile.dev` mounted — same `/api/*` route; `/admin/*` → `reverse_proxy admin-dev:5174`; everything else → `reverse_proxy staff-dev:5173`; same security headers except CSP gains `connect-src 'self' ws: wss:` for HMR.
  - Still only `proxy` publishes ports.

- [ ] **Step 1: Implement** the files.
- [ ] **Step 2: Verify:** stack up with the override; `curl -s localhost:8080/ | grep -q '/@vite/client'` and `curl -s localhost:8080/admin/ | grep -q '/admin/@vite/client'` → both match; `curl -s localhost:8080/api/v1/health` → `"db":"up"`; edit the staff title string and confirm the browser updates without reload (manual check, note result in the commit message).
- [ ] **Step 3: Commit** `feat(infra): add hot-reload compose override`.

### Task 11: CI workflow

**Files:**
- Create: `.github/workflows/ci.yml`
- Modify: `docs/WORKFLOW.md` (replace "Exact command names ... once project manifests and CI exist" with the actual commands table)

**Interfaces:**
- Produces jobs on PRs to `develop`/`main` and pushes to them:
  - `checks`: setup Node 26 + pnpm 11 (corepack), `pnpm install --frozen-lockfile`, `pnpm format:check`, `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm api:check`, `pnpm build`, `node scripts/check-pwa.mjs apps/staff/dist / --deny '/^\/admin\//,/^\/api\//'`, `node scripts/check-pwa.mjs apps/admin/dist /admin/ --deny '/^\/api\//'`.
  - `integration`: `pnpm --filter @ge/server test:int` (Testcontainers on the runner's Docker); `cd apps/ocr && uv run pytest`.
  - `stack`: `cp .env.example .env`, `docker compose up -d --build --wait`, `./scripts/smoke-stack.sh`, `pnpm --filter @ge/e2e exec playwright install --with-deps chromium`, `pnpm --filter @ge/e2e test`, `docker compose logs` on failure, `docker compose down -v`.

- [ ] **Step 1: Implement** workflow and WORKFLOW.md command table.
- [ ] **Step 2: Verify locally:** run every command of `checks` and `integration` in sequence → all exit 0. (The workflow itself runs once a GitHub remote exists — no remote is configured yet.)
- [ ] **Step 3: Commit** `ci: add checks, integration, and compose smoke workflow`.

---

### Task 12: License (AGPL-3.0-or-later)

**Files:**
- Create: `LICENSE` (verbatim GNU AGPLv3 text from gnu.org)
- Modify: every `package.json` (root, `apps/*`, `packages/*`, `e2e`) → `"license": "AGPL-3.0-or-later"`; `apps/ocr/pyproject.toml` → `license = "AGPL-3.0-or-later"`; `README.md` (License section); `docs/PLAN.md`; spec §3.
- Test: `scripts/check-license.mjs`

**Interfaces:**
- Produces: `node scripts/check-license.mjs` — exits 1 if `LICENSE` is missing or not AGPLv3, or any workspace manifest lacks `AGPL-3.0-or-later`. CI `checks` runs it.

- [ ] **Step 1: Write** `scripts/check-license.mjs`; run it → FAIL (no `LICENSE`, manifests lack the field).
- [ ] **Step 2: Implement** the files above; run it → PASS. Network note: the AGPLv3 text is fetched from gnu.org only with the user's permission (AGENTS.md).
- [ ] **Step 3: Commit** `chore: license under AGPL-3.0-or-later`.

---

### Task 13: Grouped source layout

Pure moves plus import/path updates; no behavior change.

**Target layout:**
- `packages/ui/src/`: `components/` (button, status-badge — primitives), `features/` (health-indicator, language-switcher, update-toast), `styles/` (theme.css, admin-theme.css), `lib/` (cn.ts), `testing/` (test-setup.ts, test-utils.tsx), `index.ts`. Package `exports` keep the public names `@ge/ui/theme.css` and `@ge/ui/admin-theme.css`, pointing at `styles/`.
- `packages/api-client/src/`: `client/` (fetcher + test), `generated/` (unchanged, orval output), `index.ts`.
- `packages/contracts/src/`: `schemas/` (health + test), `index.ts`.
- `packages/i18n/src/`: `locales/<lng>/*.json`, `setup/` (createI18n, locale constants, parity test), `index.ts`.
- `apps/staff/src/` and `apps/admin/src/`: `app/` (router.tsx, app.css), `layout/` (shell + test), `pwa/` (pwa-update.tsx), `routes/`, `testing/` (test-setup.ts), `main.tsx`.
- `apps/server/src/`: `app/` (app.ts, app.module.ts), feature folders unchanged (`config/`, `db/`, `health/`, `openapi/`), `main.ts`.
- `apps/ocr` (`app/`, `tests/`) and `e2e/tests/` are already grouped.

- [ ] **Step 1:** Move files with `git mv`; update imports, `index.html` entry, vitest `setupFiles`, `tsconfig.build.json` excludes, orval output path, package `exports`.
- [ ] **Step 2: Verify:** `pnpm format:check && pnpm lint && pnpm typecheck && pnpm test && pnpm build` + both `check-pwa` runs → exit 0; `docker compose up -d --build --wait && ./scripts/smoke-stack.sh` → all checks passed; e2e green.
- [ ] **Step 3:** Update spec §6 Repository layout. **Commit** `refactor: group package sources by responsibility`.

### Task 14: Physical-disk mounts and daily database backup

**Files:**
- Create: `infra/backup/{Dockerfile,entrypoint.sh,ge-backup.sh}`, `scripts/check-backup.sh`
- Modify: `compose.yaml` (postgres `${PGDATA_PATH:-./.data/postgres}:/var/lib/postgresql`; drop `pgdata` named volume; new `db-backup` service), `.env.example` (`PGDATA_PATH`, `BACKUP_PATH`, `BACKUP_SCHEDULE=30 2 * * *`, `BACKUP_RETENTION_DAYS=14`), `.github/workflows/ci.yml` (stack job runs `check-backup.sh`), README, spec §3/§7a, PLAN.md, WORKFLOW.md.

**Interfaces:**
- `db-backup`: `postgres:18-alpine` + busybox `crond`; `ge-backup` = `pg_dump | gzip -9` → `/backup/.<day>.partial` → `gzip -t` → `mv` to `/backup/YYYY-MM-DD.sql.gz`; prunes `????-??-??.sql.gz` older than `BACKUP_RETENTION_DAYS`. Internal network only, no ports.

- [ ] **Step 1:** Write `scripts/check-backup.sh` (cron entry exists; `ge-backup` produces today's file on the host mount; valid gzip; planted `2000-01-01.sql.gz` is pruned; dump restores into an empty DB with ≥1 Drizzle migration row). Run → FAIL (no service).
- [ ] **Step 2:** Implement; `docker compose up -d --build --wait && ./scripts/check-backup.sh && ./scripts/smoke-stack.sh` → PASS. Cron fires: with `BACKUP_SCHEDULE='* * * * *'` the log shows `backup ok` within 70 s.
- [ ] **Step 3: Commit** `feat(infra): bind-mount data dirs and add daily database backup`.

### Task 15: Visual parity check against docs/pwa-prototype

**Files:**
- Create: `e2e/tests/visual.spec.ts`, `e2e/playwright.visual.config.ts`
- Modify: `e2e/package.json` (`test:visual`), `e2e/.gitignore` (`visual-output/`), `.prettierignore`

**Interfaces:**
- `pnpm --filter @ge/e2e test:visual` opens `docs/pwa-prototype/staff.html` and `admin.html` (file://) and the running app (`/`, `/admin/`) at mobile and desktop sizes, writes `visual-output/<surface>-<project>-{prototype,app}.png`, and asserts the shared design tokens match: page background, header/brand colour, accent colour, base font family.

- [ ] **Step 1:** Write the spec; run → FAIL if any token differs (prove with a deliberate token mutation).
- [ ] **Step 2:** Make it pass; review the screenshots; ledger the verdict.
- [ ] **Step 3: Commit** `test(e2e): add visual parity check against the prototype`.

---

## Not in this slice

Identity, tenancy schema, RLS policies on real tables, platform-admin CLI bootstrap (`platform:create-admin`), and demo seed → Slice 1/2 plans. Real PaddleOCR → Slice 4. Encrypted off-site backups → Slice 4 (local daily dumps are Task 14).

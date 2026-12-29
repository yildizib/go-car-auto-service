# Slice 1 — Identity and Tenancy Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task (the user does not allow subagents). Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Real sign-in for staff and platform admins, tenant provisioning, tenant administration (users, roles, locations), and database-enforced tenant isolation.

**Architecture:**
- **Database:** identity tables follow ERD §A, plus `AUDIT_EVENT`. Every tenant table has composite tenant FKs and forced RLS. The policies read transaction-local `app.*` settings. Platform code reaches the global and cross-tenant rows only through `SET LOCAL ROLE ge_platform`.
- **NestJS auth modules:**
  - staff sign-in at `/api/v1/auth/*`;
  - platform sign-in at `/api/v1/platform/auth/*`;
  - each issues a short-lived JWT for its own audience and a rotating HttpOnly refresh cookie;
  - one request-scoped transaction runner sets the RLS context.
- **Clients:** both PWAs keep the access token in memory and restore the session through the refresh cookie on load.

**Tech Stack:**
- Existing: NestJS 12 + Fastify, Drizzle + `pg`, Zod contracts, orval, React 19 + TanStack Router/Query, i18next, Vitest, Testcontainers, Playwright.
- New: `jose`, `@node-rs/argon2`, `@fastify/cookie`, `@fastify/rate-limit`.

**Spec:** `docs/superpowers/specs/2026-12-30-slice-1-identity-tenancy-design.md`.
- Parent spec: `docs/superpowers/specs/2026-12-29-pwa-platform-design.md`.
- Product rules: `docs/PLAN.md`, `docs/ERD.md` §A/§D, `docs/FLOWS.md` F1/F14/F16, `docs/WORKFLOW.md`.

## Global Constraints

- Work on `codex/feature/identity-tenancy-2` (issue #2).
  - Commit subjects: `#2: <imperative summary>`.
  - Every commit message ends with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>` followed by a last line `AI-claude-opus-5-5`.
  - Commit only within this authorized plan; no push, PR or merge without the user's request.
- Source layout: group by feature in sub-folders. Only entry files sit at the `src/` root. Tests sit next to the file they test; DB/HTTP integration tests go in `apps/server/test/**/*.int.test.ts`.
- **RLS:**
  - Every table with `tenant_id` has `ENABLE` and `FORCE ROW LEVEL SECURITY`; `test/db/rls-guard.int.test.ts` must stay green.
  - Tenant policies are `TO ge_app USING (tenant_id = current_setting('app.tenant_id', true)::uuid)`, with the same `WITH CHECK`.
- `ge_app` stays `NOBYPASSRLS`. `ge_platform` is `NOLOGIN NOBYPASSRLS`, granted to `ge_app`. `ge_app` is `NOINHERIT`, so it gets nothing without `SET ROLE`.
- **Tenant references:** every one uses a composite `(tenant_id, x_id)` FK to `(tenant_id, id)`.
- **Tokens:**
  - Access JWT: HS256, 15 min. Staff tokens use `aud: 'ge-staff'` with `JWT_SECRET`; platform tokens use `aud: 'ge-platform'` with `PLATFORM_JWT_SECRET`.
  - Staff refresh cookie: `ge_rt`, path `/api/v1/auth`, 30 days.
  - Platform refresh cookie: `ge_prt`, path `/api/v1/platform/auth`, 12 h.
  - Both cookies: `HttpOnly; SameSite=Strict; Secure` unless `COOKIE_SECURE=false`.
  - Refresh tokens are 32 random bytes in base64url; only their SHA-256 hex is stored.
- **Passwords:**
  - argon2id with the `@node-rs/argon2` defaults.
  - Minimum length 10. The new password must differ from the current one.
  - Temporary passwords: 16 chars from `[A-Za-z0-9]` with `crypto.randomInt`; they expire after 72 h.
- **TOTP:**
  - RFC 6238: SHA-1, 6 digits, 30 s step, accepts steps −1..+1.
  - Reject any step ≤ `platform_admin.totp_last_step`.
  - The secret is 20 random bytes, stored AES-256-GCM-encrypted with `TOTP_ENCRYPTION_KEY` (64 hex chars).
- **Login:**
  - `@fastify/rate-limit`: 10 requests per minute per IP on `POST /auth/login`, `POST /platform/auth/login` and `POST /platform/auth/totp`.
  - Every failure returns a generic `401 { code: 'invalid_credentials' }`. The exception is an expired temporary password, which returns `401 { code: 'temporary_password_expired' }`.
- **Permissions:**
  - Keys come only from the ERD §A catalog (exact list in Task 1).
  - Authorization never checks a role name.
  - Permissions are loaded from the database on every authenticated request.
- No secrets in audit JSON, logs, URLs, `localStorage` or `IndexedDB`. Configuration comes from `.env` (template `.env.example`).
- UI copy exists in `tr`, `en` and `es` with key parity (`packages/i18n` parity test). The default locale is `tr`.
- **Visual parity:** after each UI task, run `pnpm --filter @ge/e2e test:visual`, compare the screenshots with `docs/pwa-prototype` (team tabs and top-bar location selector; admin login card), and ledger `Task N: visual: <same|similar|differs: …>`. A "differs" verdict is fixed before the task is complete.
- Docs change in the same task as the behaviour (ERD, PLAN, FLOWS, WORKFLOW, README, `.env.example`).
- **Run every shell command through `rtk`.** Before each task-done: `pnpm lint && pnpm typecheck && pnpm test`, plus `pnpm --filter @ge/server test:int` for server tasks.

## Review Focus

1. **Cross-tenant reads through a guessed ID.**
   - Expected: a tenant-A token on any tenant-scoped endpoint, given a tenant-B user, role or location ID, returns `404`. It must not return `403`, which would leak that the ID exists.
   - Tests: Task 7 (`isolation.int.test.ts`) and Task 2 (direct SQL).
2. **Refresh-token replay.**
   - Expected: presenting an already-rotated refresh token revokes the session family, so the current token stops working too.
   - Tests: Task 4 and Task 8.
3. **Concurrent last-admin removal.**
   - Expected: two parallel requests that each remove one of two remaining admins leave exactly one active admin; one request gets `409 { code: 'last_admin' }`.
   - Test: Task 7, with `Promise.all`.
4. **A pending-password or pre-tenant token reaching business routes.**
   - Expected: a token with `pwd: true` or without `tid` gets `403` on every route except `/auth/password`, `/auth/session/*`, `/auth/me` and `/auth/logout`.
   - Test: Task 6.
5. **Inactive state not taking effect.**
   - Expected: after a user, membership, location or tenant is deactivated, the user's next request fails. A deactivated active location → `409 { code: 'location_inactive' }`; anything else → `401`.
   - Test: Task 6.

---

### Task 1: Identity schema, catalog seed, RLS and platform role

**Files:**
- Create:
  - `apps/server/src/db/schema/identity.ts`
  - `apps/server/src/db/schema/audit.ts`
  - `apps/server/src/db/schema/permissions-catalog.ts`
  - `apps/server/drizzle/0001_identity.sql` (generated)
  - `apps/server/drizzle/0002_identity_rls.sql` (hand-written, `drizzle-kit generate --custom`)
  - `apps/server/test/db/identity-schema.int.test.ts`
- Modify:
  - `apps/server/src/db/schema/index.ts`
  - `infra/postgres/roles.sql`
  - `apps/server/test/db/roles.int.test.ts`
  - `docs/ERD.md` §A/§D, `README.md`

**Interfaces:**
- Produces Drizzle tables:
  - global: `tenant`, `appUser`, `authSession`, `platformAdmin`, `permissionDefinition`;
  - tenant-scoped: `location`, `tenantMembership`, `membershipLocation`, `tenantRole`, `membershipRole`, `rolePermission`, `supportSession`, `auditEvent`.
- Produces `PERMISSION_KEYS: readonly PermissionKey[]` and `DEFAULT_ROLES: { name: 'Reception'|'Technician'|'Chief'|'Tenant Admin'; protectedAdmin: boolean; permissions: PermissionKey[] }[]`, both from `permissions-catalog.ts`.

Column rules (ERD §A, with these additions):
- **Mutable tables:** `created_at`, `updated_at` and `version bigint not null default 1`.
- **Status columns:** enums `active|inactive`. `tenant.status` also allows `suspended`.
- **`app_user`:**
  - `login_name` is unique on `lower(login_name)`;
  - `temp_password_expires_at` is nullable;
  - adds `failed_login_count int default 0`.
- **`auth_session`:**
  - `audience` enum `staff|platform`;
  - `family_id uuid`, `tenant_id uuid null`, `membership_id uuid null`, `active_location_id uuid null`;
  - `refresh_token_hash` unique, plus `replaced_at timestamptz null`, `last_used_at`;
  - global table, no `tenant_id` FK to tenant tables (keeps the RLS guard semantics), with a comment saying why.
- **`platform_admin`:** adds `totp_secret_enc bytea not null` and `totp_last_step bigint not null default 0`.
- **`audit_event`:**
  - `tenant_id` is nullable (platform events), and a NULL `tenant_id` row is visible only to `ge_platform`;
  - `actor_user_id` is nullable;
  - `location_id` is nullable;
  - `support_session_id` is nullable;
  - the app roles may only INSERT and SELECT it.
- **Composite uniques:** `(tenant_id, id)` on `location`, `tenant_membership` and `tenant_role`. Partial unique index for one `protected_admin` role per tenant.

`0002_identity_rls.sql` content (decided here):
- For each tenant table: `ENABLE` and `FORCE ROW LEVEL SECURITY`, then:
  - policy `tenant_isolation` `TO ge_app` on tenant id;
  - policy `platform_all` `TO ge_platform USING (true) WITH CHECK (true)`.
- On `tenant_membership`, an extra policy `own_memberships` `FOR SELECT TO ge_app USING (user_id = current_setting('app.user_id', true)::uuid)`. Add the same per-user SELECT policy to `tenant`, `location`, `membership_location`, `membership_role` and `role_permission`, through `EXISTS` on the user's own membership.
- **`tenant` table:**
  - `ENABLE` and `FORCE` RLS;
  - `ge_app` can SELECT only its `app.tenant_id` row or tenants of its own memberships;
  - `ge_platform` has all rights.
- `REVOKE UPDATE, DELETE ON audit_event FROM ge_app, ge_platform`.
- `GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO ge_platform`, and `GRANT SELECT ON permission_definition TO ge_app`.
- Seed `permission_definition` with every key and a description:

```text
appointment.read appointment.create appointment.update appointment.cancel
customer.read customer.create customer.update
vehicle.read vehicle.create vehicle.update_open vehicle.amend_delivered
visit.read visit.create visit.update_open visit.close visit.cancel visit.amend_closed
checklist.apply checklist.update operation.create operation.update_open operation.void_open media.add media.void_open history.read
template.manage user.manage role.manage location.manage tenant.settings audit.read
```

Default roles:
- **Reception = Technician:** every appointment, customer, `vehicle.read/create/update_open`, `visit.read/create/update_open` and every work key.
- **Chief:** the same plus `visit.close` and `visit.cancel`.
- **Tenant Admin (protected):** every key.
- Required permissions of the protected role: all keys. Removing any key from it is rejected (enforced in Task 7).

`roles.sql` additions:
- idempotent `CREATE ROLE ge_platform NOLOGIN NOSUPERUSER NOBYPASSRLS` (via `\gexec` guarded by `pg_roles`);
- `GRANT ge_platform TO ge_app`;
- `GRANT USAGE ON SCHEMA public TO ge_platform`.

README note: an existing local `.data/postgres` needs `docker compose down && rm -rf .data/postgres`, or this snippet run once as the superuser.

- [ ] **Step 1: Write the failing tests** in `identity-schema.int.test.ts`, using `startPostgres()`, an owner seed of two tenants, and a `ge_app` client:
  - `seeds the fixed permission catalog`: `select count(*) from permission_definition` is 31, and the set equals `PERMISSION_KEYS`.
  - `app role sees only rows of app.tenant_id`: in a transaction with `set_config('app.tenant_id', A, true)`, `select tenant_id from location` returns only A.
  - `app role sees no tenant rows without context`: without `set_config`, `select count(*) from location` is 0.
  - `composite FK rejects cross-tenant membership_location`: as the owner, inserting `(tenant A, membership of A, location of B)` throws `foreign key`.
  - `insert with another tenant_id is rejected by WITH CHECK`: as `ge_app` with context A, inserting a location for B throws `row-level security`.
  - `only one protected admin role per tenant`: a second insert throws `unique`.
  - `user reads own memberships before tenant selection`: with only `app.user_id` set, the user sees their two memberships (A, B) and nothing else.
  - `ge_platform sees every tenant`: with `set local role ge_platform`, `select count(*) from tenant` is 2.
  - `app role cannot update audit_event`: `update audit_event set action='x'` throws `permission denied`.
  - In `roles.int.test.ts`, `platform role cannot log in and has no BYPASSRLS`: `pg_roles` row `{rolcanlogin:false, rolbypassrls:false}`.
- [ ] **Step 2:** Run `rtk test pnpm --filter @ge/server test:int`. Expected: FAIL, because the relations do not exist.
- [ ] **Step 3:** Implement the schema files and `roles.sql`. Run `pnpm --filter @ge/server exec drizzle-kit generate --name identity`, then `drizzle-kit generate --custom --name identity_rls`, and write the SQL above.
- [ ] **Step 4:** Run `rtk test pnpm --filter @ge/server test:int`. Expected: PASS, including `rls-guard`.
- [ ] **Step 5:** Update `docs/ERD.md` §A:
  - the diagram gains the new `AUTH_SESSION`, `PLATFORM_ADMIN` and `APP_USER` columns;
  - a "Database roles" paragraph covers `ge_owner`, `ge_app` and `ge_platform`, and the own-membership policy.
- [ ] **Step 6:** Commit `#2: add identity schema, permission catalog and RLS policies`.

### Task 2: Transaction runner and RLS context

**Files:**
- Create:
  - `apps/server/src/db/tx/tx-runner.ts`
  - `apps/server/test/db/tx-runner.int.test.ts`
  - `apps/server/src/common/request-id.ts`
- Modify: `apps/server/src/db/db.module.ts`

**Interfaces:**
- Produces `type Tx = NodePgTransaction<…>`.
- Produces `class TxRunner`:
  - `tenant<T>(ctx: { tenantId: string; userId: string; requestId: string }, fn: (tx: Tx) => Promise<T>): Promise<T>`
  - `user<T>(ctx: { userId: string; requestId: string }, fn)` (pre-tenant)
  - `platform<T>(ctx: { userId: string | null; requestId: string }, fn)`, which runs `set local role ge_platform`
  - `anonymous<T>(requestId, fn)` (login lookups on global tables only)
- Every runner executes `select set_config('app.tenant_id',$1,true), set_config('app.user_id',$2,true), set_config('app.request_id',$3,true)` first.
- Produces `requestIdOf(req: FastifyRequest): string`, which takes `x-request-id` when it is a UUID and otherwise uses `req.id`. Fastify is configured with `genReqId: () => randomUUID()`.

- [ ] **Step 1: Write the failing tests** (`test/db/tx-runner.int.test.ts`):
  - `tenant() scopes reads to the tenant`;
  - `settings do not leak to the next transaction on the same pooled connection` (pool `max: 1`, run `tenant(A)` then `anonymous`, and `current_setting('app.tenant_id', true)` is `''` or null);
  - `platform() sees all tenants and tenant() after it does not` (same pool);
  - `an exception rolls back the transaction`.
- [ ] **Step 2:** Run it. Expected: FAIL (module missing).
- [ ] **Step 3:** Implement `TxRunner` with `db.transaction(async (tx) => { await tx.execute(sql\`…\`); return fn(tx); })`. Register it in `DbModule`.
- [ ] **Step 4:** Run it. Expected: PASS.
- [ ] **Step 5:** Commit `#2: add RLS-scoped transaction runner`.

### Task 3: Security primitives and configuration

**Files:**
- Create in `apps/server/src/security/`, each with a `*.test.ts`:
  - `passwords.ts`
  - `tokens.ts`
  - `totp.ts`
  - `secret-box.ts`
  - `temp-password.ts`
- Modify:
  - `apps/server/src/config/env.ts` (+ test)
  - `.env.example`
  - `compose.yaml` (api and migrate env)
  - `.github/workflows/ci.yml` (if the job needs envs)
  - `README.md`

**Interfaces:**
- `hashPassword(p: string): Promise<string>` and `verifyPassword(hash: string, p: string): Promise<boolean>`.
- `newRefreshToken(): { token: string; hash: string }` and `hashRefreshToken(t: string): string`.
- `signAccess(claims: AccessClaims, aud: 'ge-staff'|'ge-platform', secret: string, now?: Date): Promise<string>` and `verifyAccess(token, aud, secret): Promise<AccessClaims>`.
- `AccessClaims = { sub: string; sid: string; tid?: string; mid?: string; lid?: string; pwd?: true }`.
- `totpCode(secret: Buffer, step: number): string` and `verifyTotp(secret: Buffer, code: string, now: Date, lastStep: number): number | null` (returns the matched step) and `otpauthUri(secret: Buffer, label: string): string` (base32 secret, issuer `Go Electric`).
- `sealSecret(plain: Buffer, keyHex: string): Buffer` and `openSecret(sealed: Buffer, keyHex: string): Buffer` (iv ∥ tag ∥ ciphertext).
- `generateTempPassword(): string`.
- `Env` gains:
  - required: `JWT_SECRET`, `PLATFORM_JWT_SECRET` (each ≥ 32 chars and different from each other) and `TOTP_ENCRYPTION_KEY` (64 hex);
  - optional: `COOKIE_SECURE: boolean` (default `true`; only the string `false` disables it).

- [ ] **Step 1: Write the failing tests:**
  - `verifyPassword` round-trips, and a wrong password gives false.
  - **TOTP:**
    - RFC 6238 SHA-1 vectors: secret `12345678901234567890`; at t=59 the 8-digit code is `94287082`, so the 6-digit code is `287082`; at t=1111111109 it is `081804`; at t=1234567890 it is `005924`.
    - `verifyTotp` accepts the previous step and the next step.
    - It rejects a step ≤ `lastStep` (replay), rejects ±2 steps, and rejects non-6-digit input.
  - **`signAccess`/`verifyAccess`:**
    - a staff token fails `verifyAccess(…, 'ge-platform', …)`;
    - an expired token (`now` 16 min earlier) fails.
  - **Secret box and temp password:**
    - `openSecret(sealSecret(x))` equals `x`;
    - a tampered byte throws;
    - `generateTempPassword()` matches `/^[A-Za-z0-9]{16}$/`, and 100 samples are all distinct.
  - **`loadEnv`:**
    - names each missing secret;
    - rejects a `TOTP_ENCRYPTION_KEY` that is not 64 hex chars;
    - rejects `JWT_SECRET === PLATFORM_JWT_SECRET`.
- [ ] **Step 2:** Run `rtk test pnpm --filter @ge/server test`. Expected: FAIL.
- [ ] **Step 3:** Add the dependencies:
  - `pnpm --filter @ge/server add jose @node-rs/argon2 @fastify/cookie @fastify/rate-limit`;
  - implement TOTP with `createHmac('sha1')` (RFC 4226 dynamic truncation) and base32 per RFC 4648, no padding.
- [ ] **Step 4:** Run the tests. Expected: PASS.
- [ ] **Step 5:** Configuration:
  - `.env.example`: a "Security" section with `JWT_SECRET`, `PLATFORM_JWT_SECRET` and `TOTP_ENCRYPTION_KEY` as `change-me-…` placeholders of valid length, generation hints (`openssl rand -hex 32`), and `COOKIE_SECURE=false` with the comment "set true behind HTTPS".
  - Pass the values to `api` in `compose.yaml`.
  - README server section: generate the three secrets.
- [ ] **Step 6:** Verify the stack image still builds and boots: `rtk docker compose up -d --build --wait && ./scripts/smoke-stack.sh`. Expected: health `ok` (proves `@node-rs/argon2` loads on alpine).
- [ ] **Step 7:** Commit `#2: add password, token, TOTP and secret primitives`.

### Task 4: Staff authentication API

**Files:**
- Create:
  - `apps/server/src/auth/staff/auth.controller.ts`
  - `apps/server/src/auth/staff/auth.service.ts`
  - `apps/server/src/auth/staff/auth.module.ts`
  - `apps/server/src/auth/sessions/session.repository.ts` (shared with the platform)
  - `apps/server/src/audit/audit.writer.ts`
  - `packages/contracts/src/schemas/auth.ts` (+ test)
  - `apps/server/test/support/app.ts`, which builds the Nest app against Testcontainers, seeds through the owner URL, and exposes `inject`
  - `apps/server/test/auth/staff-auth.int.test.ts`
- Modify:
  - `apps/server/src/app/app.ts` (register `@fastify/cookie` and `@fastify/rate-limit`, `genReqId`)
  - `apps/server/src/app/app.module.ts`

**Interfaces (HTTP, all under `/api/v1/auth`):**
- `POST /login {loginName, password}` → `200 { accessToken, session: SessionView }` and sets `ge_rt`.
  - The JWT has `pwd: true` when `must_change_password`.
  - It has `tid`/`mid` when the user has exactly one active membership, and `lid` when that membership has exactly one active location.
- `POST /refresh` uses the cookie → `200 { accessToken, session }` and rotates the cookie.
  - A missing or unknown cookie → `401`.
  - A reused token → revoke the family, then `401 { code: 'session_revoked' }`.
- `POST /logout` → `204`, revokes the session and clears the cookie.
- `POST /password {currentPassword, newPassword}` (needs any staff token) → `200 { accessToken, session }`. It clears `must_change_password` and `temp_password_expires_at`, and revokes the user's other sessions.
- `GET /me` → `SessionView`.

Contract:
- `SessionView = { user: { id, loginName }; passwordChangeRequired: boolean; memberships: { membershipId, tenantId, tenantName, displayName }[]; tenantId: string | null; activeLocation: { id, name, timeZone } | null; locations: { id, name, timeZone }[]; permissions: PermissionKey[] }`.
- `locations` and `permissions` are empty before tenant selection.
- `AuditWriter.write(tx, { action, tenantId?, actorUserId?, locationId?, subjectType?, subjectId?, before?, after?, reason? })` gets `request_id` from `current_setting('app.request_id')`.

Rules:
- An unknown user, a wrong password, an inactive user and a platform-admin user all return `401 invalid_credentials`.
- Every failure increments `failed_login_count` and audits `auth.login.failed` with `after: { loginName }`. Success resets it and audits `auth.login.succeeded`.

- [ ] **Step 1: Write the failing tests** (`staff-auth.int.test.ts`; seed: user `ayse` in tenants A and B, user `mehmet` with a temporary password in A, a platform admin `root`):
  - `login with one membership returns a tenant-scoped token and Set-Cookie ge_rt; HttpOnly; SameSite=Strict; Path=/api/v1/auth`;
  - `login with two memberships returns a token without tid and lists both memberships`;
  - `wrong password, unknown user, inactive user and platform admin all return 401 invalid_credentials`;
  - `expired temporary password returns 401 temporary_password_expired`;
  - `temporary password login sets passwordChangeRequired and pwd claim`;
  - `password change rejects a new password shorter than 10 or equal to the current one (400)`;
  - `password change clears the flag and returns a token without pwd`;
  - `refresh rotates the cookie and the old cookie then revokes the family (second refresh with the old cookie 401 session_revoked, and the new cookie also 401)`;
  - `logout clears the cookie and refresh then returns 401`;
  - `the 11th login within a minute from one IP returns 429`;
  - `login writes auth.login.succeeded and failed audit rows without the password` (no audit JSON contains the submitted password string).
- [ ] **Step 2:** Run `rtk test pnpm --filter @ge/server test:int`. Expected: FAIL (404s).
- [ ] **Step 3:** Implement the module. Use `TxRunner.anonymous` for the login lookup (global tables) and `TxRunner.user` to read memberships.
- [ ] **Step 4:** Run the tests. Expected: PASS.
- [ ] **Step 5:** Commit `#2: add staff sign-in, refresh rotation and password change`.

### Task 5: Tenant and active-location selection

**Files:**
- Modify: `apps/server/src/auth/staff/auth.controller.ts` and `auth.service.ts`, `packages/contracts/src/schemas/auth.ts`.
- Test: `apps/server/test/auth/session-selection.int.test.ts`.

**Interfaces:**
- `POST /auth/session/tenant {tenantId}`:
  - the membership must be active and the tenant active, otherwise `404`;
  - stores `tenant_id` and `membership_id` on the session and clears the location; if the membership has exactly one active location, that location is set;
  - returns `{ accessToken, session }`.
- `POST /auth/session/location {locationId}`:
  - needs `tid`;
  - the location must be active and assigned to the membership; an unassigned one → `403 { code: 'location_not_assigned' }`, an inactive one → `409 location_inactive`;
  - returns `{ accessToken, session }`.
- `refresh` reissues claims from the session row, so tenant and location survive a reload.

- [ ] **Step 1: Write the failing tests:**
  - `selecting tenant B as ayse returns a token with tid B and B's locations only`;
  - `selecting a tenant without membership returns 404`;
  - `selecting an unassigned location returns 403 location_not_assigned`;
  - `selecting an inactive location returns 409 location_inactive`;
  - `refresh after selection keeps tid and lid`;
  - `single-location membership gets lid automatically`;
  - two locations of tenant A with zones `Europe/Istanbul` and `America/New_York`: `activeLocation.timeZone is returned as stored (Europe/Istanbul)`.
- [ ] **Step 2:** Run them. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run them. Expected: PASS.
- [ ] **Step 5:** Commit `#2: add tenant and active location selection`.

### Task 6: Staff guard, permission and location policies

**Files:**
- Create:
  - `apps/server/src/auth/staff/staff-auth.guard.ts`
  - `apps/server/src/auth/staff/permissions.decorator.ts`
  - `apps/server/src/auth/staff/current-actor.ts`
  - `apps/server/src/auth/staff/tenant-tx.interceptor.ts`
  - `apps/server/test/auth/guard.int.test.ts`
  - `apps/server/test/support/probe.controller.ts` (test-only module mounted by `test/support/app.ts`)
- Modify: `apps/server/src/app/app.module.ts`.

**Interfaces:**
- `@RequirePermissions(...keys: PermissionKey[])`.
- `@RequireActiveLocation()` for location-scoped writes (used from slice 2 on; proven here with the probe).
- `@AllowPendingPassword()` and `@AllowWithoutTenant()` for the `/auth/*` routes from Tasks 4–5.
- `@CurrentActor() actor: { userId, sessionId, tenantId, membershipId, activeLocationId: string | null, permissions: ReadonlySet<PermissionKey> }`.
- `@Tx() tx: Tx`: the guard runs inside `TxRunner.tenant`, opened by `TenantTxInterceptor`, and the handler's queries share that transaction.

Guard order:
1. Bearer header. Missing → `401`.
2. Verify with `aud: 'ge-staff'`. A failure, including a platform token → `401`.
3. The session row must be unrevoked and the user active. Otherwise → `401`.
4. `pwd` → `403 password_change_required`, unless the route allows it.
5. No `tid` → `403 tenant_required`, unless allowed.
6. Within the tenant tx, load the membership (active) and the tenant (active). Otherwise → `401`. Load the permissions from the membership roles that are active.
7. A missing permission → `403 { code: 'forbidden', missing: [...] }`.
8. `@RequireActiveLocation`: no `lid`, or the location is no longer assigned or active → `409 location_inactive`, or `403 location_not_assigned`.

- [ ] **Step 1: Write the failing tests** against probe routes `GET /probe/read` (`user.manage`) and `POST /probe/location-write` (`@RequireActiveLocation`):
  - `no token 401; platform token 401; tampered token 401`;
  - `token with pwd gets 403 password_change_required on probe but 200 on /auth/me`;
  - `pre-tenant token gets 403 tenant_required`;
  - `missing permission returns 403 forbidden with missing keys`;
  - `revoking the role permission takes effect on the next request` (owner deletes the `role_permission` row; the same token gets `403`);
  - `deactivated membership, user, or tenant gets 401 on the next request`;
  - `location write without active location 409; after location unassigned 403 location_not_assigned`;
  - `queries in the handler see only the token tenant` (the probe returns `select count(*) from location`).
- [ ] **Step 2:** Run them. Expected: FAIL.
- [ ] **Step 3:** Implement. Register the guard globally (`APP_GUARD`) for the staff controllers. Platform controllers opt out with `@PlatformRoute()`, which Task 8 consumes.
- [ ] **Step 4:** Run them. Expected: PASS.
- [ ] **Step 5:** Commit `#2: enforce permission and location policies per request`.

### Task 7: Tenant administration API (users, roles, locations)

**Files:**
- Create in `apps/server/src/tenant-admin/`: `users/` (controller, service), `roles/`, `locations/`, `admin-guard.service.ts` (last-admin checks).
- Contracts: `packages/contracts/src/schemas/tenant-admin.ts` (+ test).
- Tests: `apps/server/test/tenant-admin/{users,roles,locations,last-admin,isolation}.int.test.ts`.
- Modify: `docs/FLOWS.md` F14 (status codes and the temporary-password handoff sentence), `docs/PLAN.md` acceptance (link to the tests).

**Interfaces (under `/api/v1/tenant`):**
- **Users** (`user.manage`):
  - `GET /users` → `UserView[]`, where `UserView = { membershipId, userId, loginName, displayName, status, roleIds, locationIds, mustChangePassword, version }`;
  - `POST /users {loginName, displayName, roleIds, locationIds}` → `201 { user: UserView, temporaryPassword }`. When the login name already exists globally: if the user has no membership in this tenant, attach the membership (no new password); otherwise → `409 login_taken`;
  - `PATCH /users/:membershipId {displayName?, roleIds?, locationIds?, status?, version}`;
  - `POST /users/:membershipId/reset-password` → `{ temporaryPassword }`. Sets the flag and the expiry, and revokes that user's sessions.
- **Roles** (`role.manage`):
  - `GET /roles` → `{ id, name, protectedAdmin, status, permissions, version }[]`;
  - `GET /permissions` → catalog keys;
  - `POST /roles {name, permissions}`;
  - `PATCH /roles/:id {name?, permissions?, status?, version}`. On the protected role, changing `permissions` or `status` → `409 protected_role`.
- **Locations** (`location.manage`):
  - `GET /locations`;
  - `POST /locations {name, timeZone}` (valid IANA zone via `Intl.supportedValuesOf('timeZone')`);
  - `PATCH /locations/:id {name?, timeZone?, status?, version}`.
- Every mutation:
  - uses `WHERE version = $n`; a mismatch → `409 { code: 'version_conflict' }`;
  - writes an `AUDIT_EVENT` (`user.created`, `user.updated`, `user.password_reset`, `role.created`, `role.updated`, `location.created`, `location.updated`) with before and after values (no passwords);
  - finds a foreign-tenant ID invisible through RLS → `404`.
- **Last-admin rule:**
  - in the same transaction, `SELECT … FOR UPDATE` on the tenant's protected role row;
  - then reject with `409 last_admin` any change that would leave zero active memberships holding it: removing the role from a user, deactivating a membership, or deactivating the user.

- [ ] **Step 1: Write the failing tests:**
  - **Users:** `create user returns a 16-char temporary password once and GET never returns it`; `created user can log in and must change password`; `attach existing login from another tenant without new password`; `duplicate login in same tenant 409 login_taken`; `reset password revokes the user's sessions`.
  - **Roles:** `new role can use catalog keys only (unknown key 400)`; `protected role permissions cannot change (409 protected_role)`; `a role edit is effective on the next request of a member`.
  - **Locations:** `invalid time zone 400`; `deactivated location disappears from selection and blocks the active session`.
  - **Last admin:**
    - `removing the only admin role 409 last_admin`;
    - `deactivating the only admin 409 last_admin`;
    - `two parallel removals of two admins leave exactly one` (`Promise.all`, one `200`, one `409`, and a final count of 1).
  - **Concurrency:** `stale version 409 version_conflict`.
  - **Isolation:**
    - tenants A and B, with locations in `Europe/Istanbul` and `Europe/Madrid`;
    - `A admin PATCH of B membership/role/location returns 404`;
    - `GET lists contain only A rows`;
    - `A cannot assign B's location or role to an A user (404)`.
- [ ] **Step 2:** Run them. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run them. Expected: PASS.
- [ ] **Step 5:** Update FLOWS F14 and PLAN acceptance. Commit `#2: add tenant administration API with last-admin protection`.

### Task 8: Platform identity, CLI and sign-in

**Files:**
- Create:
  - `apps/server/src/platform/auth/{platform-auth.controller,platform-auth.service,platform-auth.guard}.ts`
  - `apps/server/src/platform/platform.module.ts`
  - `apps/server/src/cli/create-platform-admin.ts`
  - `packages/contracts/src/schemas/platform.ts`
  - `apps/server/test/platform/platform-auth.int.test.ts`
  - `apps/server/test/platform/staff-token-rejected.int.test.ts`
- Modify:
  - `apps/server/package.json` (script `"platform:create-admin": "node dist/cli/create-platform-admin.js"`)
  - `README.md`
  - `docs/FLOWS.md` F16 (the CLI bootstrap sentence)

**Interfaces:**
- **CLI:**
  - usage `node dist/cli/create-platform-admin.js --login <name>`; reads the password from stdin (no echo when stdin is a TTY); minimum 10 characters;
  - creates the `app_user` and the `platform_admin` row with a sealed TOTP secret, through `TxRunner.platform` with the `DATABASE_URL` app role;
  - prints the `otpauth://` URI and the base32 secret once;
  - an existing login → exit 1 with `login already exists`.
  - Stack usage: `docker compose run --rm -T api node dist/cli/create-platform-admin.js --login root`.
- **HTTP** (under `/api/v1/platform/auth`, marked `@PlatformRoute()`):
  - `POST /login {loginName, password}` → `200 { challengeToken }`. This is a JWT, `aud: 'ge-platform-mfa'`, 5 min, signed with `PLATFORM_JWT_SECRET`.
  - `POST /totp {challengeToken, code}` → `200 { accessToken, admin: { id, loginName } }` and sets `ge_prt`. It stores `totp_last_step`.
  - `POST /refresh`, `POST /logout` and `GET /me` follow the staff semantics, with audience `platform`.
- `PlatformAuthGuard` is applied to every `/platform/*` controller except login, totp and refresh. It verifies `aud: 'ge-platform'` and that the session is unrevoked, the admin active and the user active. It opens `TxRunner.platform`.
- **Audit:** `platform.login.succeeded`, `platform.login.failed` and `platform.mfa.failed`, with null `tenant_id`.

- [ ] **Step 1: Write the failing tests:**
  - `CLI creates an admin and prints an otpauth URI` (run the compiled CLI with `execFile`, the int DB URL and piped stdin);
  - `CLI refuses an existing login`;
  - `password step returns only a challenge token, not a session`;
  - `valid TOTP returns access token and ge_prt cookie with Path=/api/v1/platform/auth`;
  - `reused TOTP code is rejected (401)`;
  - `wrong code 401 and audited as platform.mfa.failed`;
  - `a staff user cannot pass platform login (401)`;
  - `platform refresh rotates; reuse revokes`.
  - **Staff tokens on platform routes:** in `staff-token-rejected.int.test.ts`, enumerate every registered route whose path starts with `/api/v1/platform/`, from Fastify `printRoutes` or the OpenAPI document, excluding the login, totp and refresh routes. Call each with a valid staff token and assert `401`. Also assert the list is non-empty.
- [ ] **Step 2:** Run them. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run them. Expected: PASS.
- [ ] **Step 5:** README "First platform admin" section. Commit `#2: add platform admin CLI and password plus TOTP sign-in`.

### Task 9: Tenant provisioning and listing

**Files:**
- Create:
  - `apps/server/src/platform/tenants/{tenants.controller,tenants.service}.ts`
  - `apps/server/test/platform/provisioning.int.test.ts`
- Modify: `packages/contracts/src/schemas/platform.ts`.

**Interfaces (under `/api/v1/platform/tenants`):**
- `GET /` → `{ id, name, status, defaultLocale, locationCount, activeUserCount, createdAt }[]`.
- `POST / {name, defaultLocale: 'tr'|'en'|'es', location: {name, timeZone}, admin: {loginName, displayName}}` → `201 { tenant, adminLoginName, temporaryPassword }`.
  - In one platform transaction it creates the tenant, the location, the four `DEFAULT_ROLES` with their permissions, the user (temporary password, 72 h), the membership, the protected role assignment and the location assignment.
  - It writes the audit event `platform.tenant.provisioned` with `tenant_id` set to the new tenant and the actor set to the platform user.
  - Login taken → `409 login_taken`. Any failure rolls everything back.

- [ ] **Step 1: Write the failing tests:**
  - `provisioning creates tenant, location, four roles and a protected admin`;
  - `role permissions equal DEFAULT_ROLES`;
  - `provisioned admin logs in, must change password, then GET /tenant/users succeeds`;
  - `duplicate admin login rolls back the tenant (no tenant row remains)`;
  - `list returns counts per tenant`;
  - `staff token on these routes 401` (covered by Task 8's enumeration; assert the new routes appear in that list).
- [ ] **Step 2:** Run them. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run them. Expected: PASS.
- [ ] **Step 5:** Commit `#2: add tenant provisioning and listing`.

### Task 10: Generated client and auth-aware fetcher

**Files:**
- Modify:
  - `packages/api-client/openapi.json` and `src/generated/**` (regenerated)
  - `packages/api-client/src/client/fetcher.ts` (+ test)
  - `packages/api-client/src/index.ts`
- Create: `packages/api-client/src/auth/token-store.ts` (+ test).

**Interfaces:**
- `createTokenStore(): { get(): string | null; set(t: string | null): void; subscribe(fn): () => void }`, held in memory only.
- `configureAuth({ store, refreshPath: '/api/v1/auth/refresh' | '/api/v1/platform/auth/refresh', onSessionLost: () => void })`.
- `geFetch` adds `Authorization: Bearer <token>` when one is set.
  - On `401` from any path except the refresh and login paths, it performs one single-flight refresh. Parallel 401s share one refresh promise. It then retries once.
  - If the refresh fails, it calls `onSessionLost` and throws `ApiError(401)`.

- [ ] **Step 1: Write the failing tests** (fetch mocked with `vi.fn`, which is acceptable here because the unit is the HTTP wrapper):
  - `adds bearer header when token set`;
  - `two parallel 401s trigger exactly one refresh then both retry`;
  - `refresh failure calls onSessionLost and rejects with 401`;
  - `does not retry the refresh call itself`;
  - `token store never touches localStorage` (spy on `Storage.prototype.setItem`; it is never called).
- [ ] **Step 2:** Run `rtk test pnpm --filter @ge/api-client test`. Expected: FAIL.
- [ ] **Step 3:** Implement. Then `pnpm --filter @ge/server openapi:emit && pnpm --filter @ge/api-client generate`.
- [ ] **Step 4:** Run the tests and `pnpm typecheck`. Expected: PASS.
- [ ] **Step 5:** Commit `#2: regenerate API client and add in-memory auth fetcher`.

### Task 11: Staff PWA sign-in, password change and selection

**Files:**
- Create in `apps/staff/src/`:
  - `auth/{auth-provider.tsx, use-session.ts}`
  - `routes/{login,change-password,select-tenant,select-location}.tsx` (+ tests)
  - `routes/authed.tsx` (layout route that guards)
  - `layout/location-switcher.tsx` (+ test)
- Modify:
  - `apps/staff/src/app/router.tsx`, `layout/shell.tsx`, `main.tsx`
  - `packages/i18n/src/locales/{tr,en,es}/*.json`

**Interfaces:**
- **`AuthProvider` startup:**
  - on mount it calls `POST /auth/refresh` once;
  - it shows a full-screen loader until that settles;
  - it exposes `useSession(): { session: SessionView | null; setFromAuthResponse(r); logout(): Promise<void> }`.
- **Routing rules:**
  - not signed in → `/login`;
  - `passwordChangeRequired` → `/change-password`;
  - no `tenantId` → `/select-tenant`;
  - no `activeLocation` and more than one location → `/select-location`;
  - otherwise the requested route.
- **Header:**
  - shows the active location name with a `<select>` when the user has more than one location (prototype `#loc-select` style);
  - shows the user's login and a logout button.
- **Errors:** `invalid_credentials` and `temporary_password_expired` map to i18n messages; field errors from Zod show under the fields.

- [ ] **Step 1: Write the failing component tests** (Testing Library, generated hooks mocked at the `geFetch` boundary using `msw` if already present, otherwise a `fetch` stub):
  - `login shows invalid credentials message on 401`;
  - `temporary password login navigates to change password`;
  - `change password validates min length 10 and mismatch`;
  - `two memberships shows tenant picker; picking calls /auth/session/tenant`;
  - `location switcher lists only session locations and switches`;
  - `logout clears token and returns to login`.
- [ ] **Step 2:** Run `rtk test pnpm --filter @ge/staff test`. Expected: FAIL.
- [ ] **Step 3:** Implement, with TR/EN/ES strings.
- [ ] **Step 4:** Run the tests and `pnpm --filter @ge/i18n test` (parity). Expected: PASS.
- [ ] **Step 5:** Visual check: `rtk docker compose up -d --build --wait && pnpm --filter @ge/e2e test:visual`. Adapt `visual.spec.ts` so the staff app is compared on `/login`, since `/` now redirects. Ledger the verdict.
- [ ] **Step 6:** Commit `#2: add staff sign-in, password change and location selection`.

### Task 12: Staff PWA team administration (F14)

**Files:**
- Create in `apps/staff/src/team/`:
  - `team-page.tsx` (tabs Users / Roles / Locations, as in prototype `adminTab`)
  - `users-tab.tsx`, `user-form.tsx`, `temp-password-dialog.tsx`
  - `roles-tab.tsx`, `role-form.tsx`
  - `locations-tab.tsx`, `location-form.tsx`
  - a test for each tab
- Create: `routes/team.tsx`.
- Modify: `layout/shell.tsx` (nav item "Ekip & Lokasyon", shown when any of `user.manage`, `role.manage` or `location.manage` is present), i18n files.

**Interfaces:** consume the Task 7 endpoints through the generated hooks. After each mutation, invalidate the matching list query.

UI rules:
- The temporary password is shown once in a dialog with a copy button and the text "will not be shown again". It is never cached in query data after the dialog closes; remove it from the mutation state on close.
- The protected Tenant Admin role is shown locked: permissions are read-only, with a badge.
- `409 last_admin`, `409 protected_role`, `409 version_conflict` ("record changed, reload") and `409 login_taken` map to i18n messages.
- A tab whose permission is missing is hidden.
- Permission checkboxes are grouped by the ERD catalog groups.
- The time-zone input is a searchable `<select>` from `Intl.supportedValuesOf('timeZone')`.

- [ ] **Step 1: Write the failing component tests:**
  - `users tab lists users and creating one shows the temporary password once`;
  - `closing the dialog removes the password from the DOM and query cache`;
  - `last_admin error is shown on deactivate`;
  - `protected role checkboxes are disabled`;
  - `version_conflict shows reload message`;
  - `tabs hidden without permission`;
  - `location form rejects empty name and lists IANA zones`.
- [ ] **Step 2:** Run them. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run them. Expected: PASS.
- [ ] **Step 5:** Visual check against the prototype "Ekip, Roller & Lokasyonlar" view: add a `team` case to `visual.spec.ts` that signs in through the API seed of Task 14, or ledger a manual side-by-side screenshot until Task 14 lands. Ledger the verdict.
- [ ] **Step 6:** Commit `#2: add team, role and location administration screens`.

### Task 13: Admin PWA sign-in, tenants and provisioning

**Files:**
- Create in `apps/admin/src/`:
  - `auth/{auth-provider.tsx,use-admin-session.ts}`
  - `routes/{login,tenants,provision}.tsx` (+ tests)
  - `routes/authed.tsx`
- Modify: `app/router.tsx`, `layout/shell.tsx` (nav: Tenants, Provision; logout), i18n files.

**Interfaces:**
- **Sign-in:**
  - two-step login card as in prototype `viewLogin` (password, then a 6-digit code with `inputmode="numeric" autocomplete="one-time-code"`);
  - the challenge token is held in component state only;
  - `configureAuth({ refreshPath: '/api/v1/platform/auth/refresh' })`.
- **Provisioning:**
  - the form posts to `/platform/tenants` with the fields from Task 9;
  - the success view shows the admin login and the temporary password once (handoff card) with copy;
  - leaving the view discards the password.

- [ ] **Step 1: Write the failing tests:**
  - `password step then TOTP step signs in`;
  - `wrong code shows error and stays on TOTP step`;
  - `tenants list renders counts`;
  - `provision success shows temporary password once and clears it on navigation`;
  - `login_taken error shown on admin login field`.
- [ ] **Step 2:** Run `rtk test pnpm --filter @ge/admin test`. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run them. Expected: PASS.
- [ ] **Step 5:** Visual check: admin compared on `/admin/login` against `admin.html` (login card). Ledger the verdict.
- [ ] **Step 6:** Commit `#2: add platform admin sign-in, tenant list and provisioning screens`.

### Task 14: Full-stack end-to-end and docs closure

**Files:**
- Create:
  - `e2e/tests/identity.spec.ts`
  - `e2e/support/totp.ts`, which computes RFC 6238 codes in the test (same algorithm as Task 3; duplicated on purpose so the test is independent of server code)
  - `e2e/support/stack.ts`, which runs `docker compose run --rm -T api node dist/cli/create-platform-admin.js --login e2e-root-<random>` with `execFileSync` and parses the secret
- Modify:
  - `.github/workflows/ci.yml` (stack job: nothing new if the CLI runs inside the test; ensure the `.env` secrets from `.env.example` are valid)
  - `e2e/tests/visual.spec.ts` (staff team view)
  - `docs/PLAN.md` (mark the slice 1 acceptance items with their test files)
  - `docs/superpowers/specs/2026-12-29-pwa-platform-design.md` §13 (point to the slice 1 design)
  - `README.md` (sign-in walkthrough)

**Interfaces:** consumes the CLI (Task 8), the provisioning API (Task 9) and the UIs (Tasks 11–13).

- [ ] **Step 1: Write the e2e tests** (desktop and mobile projects):
  - `platform admin signs in with TOTP and provisions a tenant` (UI: `/admin/login`, then `/admin/` provision; the temporary password is read from the handoff card);
  - `tenant admin signs in, changes password, creates a technician with two locations`;
  - `technician signs in with temporary password, changes it, picks a location, and the header shows it`;
  - `technician has no team navigation`;
  - `staff access token is rejected by /api/v1/platform/tenants (401)` (request with the in-page token, read through a `window.__geTestToken` hook only when `import.meta.env.MODE === 'e2e'`; if that hook is unwanted, use `page.request` with a token obtained from `POST /api/v1/auth/login`);
  - `reload keeps the session via refresh cookie and token is not in localStorage or sessionStorage`.
- [ ] **Step 2:** Run `rtk docker compose up -d --build --wait && rtk test pnpm --filter @ge/e2e test:e2e`. Expected: PASS, along with the existing PWA tests.
- [ ] **Step 3:** Run `pnpm --filter @ge/e2e test:visual`, review the screenshots and ledger the verdict.
- [ ] **Step 4:** Full gate: `pnpm lint && pnpm typecheck && pnpm test && pnpm --filter @ge/server test:int && pnpm format:check && node scripts/check-license.mjs`. Expected: all exit 0.
- [ ] **Step 5:** Docs: PLAN acceptance, spec pointer, README; check that the ERD changes from Task 1 match the final schema (`drizzle-kit check`).
- [ ] **Step 6:** Commit `#2: add identity end-to-end tests and close slice 1 docs`.

## Closing checks (after Task 14)

- `rtk docker compose ps`: only `proxy` publishes ports.
- `grep -rn "localStorage\|sessionStorage" apps/staff/src apps/admin/src packages/api-client/src`: only test assertions or the locale cookie helper. No token storage.
- `git log --format=%B develop..HEAD | grep -c '^AI-claude-opus-5-5$'` equals the number of commits on the branch.

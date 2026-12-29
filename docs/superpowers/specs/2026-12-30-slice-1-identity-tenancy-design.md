# Slice 1 — Identity and tenancy: design

Status: approved by the user on 2026-12-30 (issue #2). Parent spec: [PWA platform design](2026-12-29-pwa-platform-design.md) §11, slice 1. Normative sources: [PLAN.md](../../PLAN.md), [ERD.md](../../ERD.md) §A, [FLOWS.md](../../FLOWS.md) F1, F14, F16.

## Intent

Make the product usable by real people in real tenants. After this slice:

- a platform admin can sign in with a password and TOTP and provision a tenant together with its first Tenant Admin;
- the Tenant Admin can sign in, manage users, roles and locations, and hand out temporary passwords;
- staff can sign in, change their temporary password, and pick a tenant and an active location.

The database guarantees that one tenant can never see or change another tenant's rows.

## Goals

- Identity, tenancy and permission schema from ERD §A, plus `AUDIT_EVENT` from §D. Composite `(tenant_id, id)` foreign keys and forced RLS on every tenant table.
- Staff authentication:
  - sign-in; forced change of the temporary password;
  - choosing a tenant (when the user has several) and an active location (when assigned to several);
  - logout and refresh-token rotation.
- Permission guard by permission key. Revoking a permission takes effect on the next request.
- Last-admin protection, enforced in a locked transaction.
- Tenant administration (F14), as API and staff-PWA screens:
  - users: create with a temporary password, reset password, assign roles and locations, deactivate;
  - roles: create and edit from the fixed permission catalog;
  - locations: create, edit, deactivate.
- Platform:
  - the first platform admin is created with the `platform:create-admin` CLI, which also enrolls TOTP;
  - sign-in is password, then TOTP;
  - admins can list tenants and provision a tenant (tenant, first location, protected Tenant Admin role and first Tenant Admin with a temporary password).
- Tests:
  - isolation with two tenants and two locations in different IANA zones;
  - an active location outside the user's assignments is rejected;
  - last-admin protection;
  - immediate revocation;
  - a staff token is rejected on every `/platform` route.

## Non-goals (later slices)

- Support-session flow and audited support reads (slice 4). Only the `SUPPORT_SESSION` table is created now.
- The audit viewer UI (slice 3). Audit rows are written now.
- Database audit triggers on business tables. They arrive with the business tables in slices 2–3.
- Self-service password reset by email, SSO, WebAuthn.

## Anti-goals

- A platform identity that can act inside a tenant, or a tenant role that grants platform rights.
- Authorization by role name. Code checks permission keys only.
- Tokens or passwords in local storage, logs, audit JSON or URLs.

## Approaches considered

1. **Chosen: hand-rolled auth module on NestJS.**
   - Built on `jose` (JWT), `@node-rs/argon2` (argon2id, prebuilt for musl/alpine), `@fastify/cookie` and `@fastify/rate-limit`.
   - TOTP is implemented with `node:crypto` and verified against the RFC 6238 test vectors.
   - Small surface, fully testable, and it fits the "JWT in memory plus rotating HttpOnly refresh cookie" call already made in spec §13.
2. **Rejected: Passport strategies.** They add an abstraction layer without adding behaviour. Refresh rotation and the two audiences would still be custom.
3. **Rejected: an external IdP (Keycloak, Auth0).** It means another container or a SaaS dependency. Multi-tenant membership, temporary passwords and last-admin rules would still live in our database. It is overkill for the pilot.

## Decisions (user-approved)

- F14 screens are part of this slice.
- Password hashes use argon2id.
- **Access JWT:**
  - lives 15 minutes and is held only in memory;
  - carries user, session, tenant, membership and active location;
  - permissions are read from the database on every request.
- **Refresh token:**
  - opaque random value that rotates on every use; only its SHA-256 hash is stored;
  - staff cookie lives 30 days on path `/api/v1/auth`;
  - platform cookie lives 12 hours on path `/api/v1/platform/auth`;
  - cookies are HttpOnly, SameSite=Strict, and Secure unless `COOKIE_SECURE=false`;
  - reusing a rotated token revokes the whole session family.
- **Separate audiences:**
  - staff tokens use audience `ge-staff` and secret `JWT_SECRET`;
  - platform tokens use audience `ge-platform` and secret `PLATFORM_JWT_SECRET`;
  - platform routes live under `/api/v1/platform/*` and reject staff tokens.
- **Platform database role:**
  - a NOLOGIN role `ge_platform` is granted to `ge_app`;
  - platform transactions run `SET LOCAL ROLE ge_platform`;
  - platform RLS policies are `TO ge_platform`, so staff code paths never get them.
- **TOTP:**
  - SHA-1, 6 digits, 30-second step, ±1 step tolerance;
  - the last used step is stored, so replaying a code is rejected;
  - the secret is encrypted at rest with AES-256-GCM using `TOTP_ENCRYPTION_KEY`.
- **Provisioning:** creates the tenant, its first location, the four default roles (Reception, Technician, Chief, protected Tenant Admin) and the first Tenant Admin. The temporary password is shown to the platform admin once.

## Calls made by the designer (for the user to check)

- **Temporary passwords:**
  - 16 URL-safe characters, generated by the server and shown once;
  - expire after 72 hours;
  - an expired one is rejected at sign-in with "ask your admin to reset".
- **Password policy:** minimum 10 characters; the new password may not equal the temporary one.
- **Sign-in rate limit:** 10 attempts per minute per IP on staff and platform login.
- **Sign-in identifier:** a global, case-insensitive `login_name` (not an email).
- **Platform admins:** an `APP_USER` with a `PLATFORM_ADMIN` row cannot hold a tenant membership, and staff sign-in rejects such a user.
- **Tenant selection:** happens after sign-in when the user has more than one active membership; the chosen tenant and location are stored on the session row, so refresh restores them.
- **Location enforcement:** an active location must be one of the membership's assigned active locations. A Tenant Admin is not exempt.
- **Pre-tenant membership reads:**
  - a dedicated SELECT policy lets the signed-in user read their own memberships by `app.user_id`;
  - writes always need `app.tenant_id`.
- **Audit events written in this slice:**
  - `auth.login.succeeded` and `auth.login.failed`;
  - `auth.password.changed`;
  - `user.*`, `role.*`, `location.*`;
  - `platform.tenant.provisioned` and `platform.login.*`.
  - Secrets never enter audit JSON.

## Left to the builder

- Internal module layout under `apps/server/src/` (grouped by feature).
- Exact copy for screens, in TR/EN/ES with key parity.
- Component-level visual design, following the prototype's admin tabs and top-bar location selector.

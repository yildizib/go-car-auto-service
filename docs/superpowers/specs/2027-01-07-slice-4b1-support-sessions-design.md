# Slice 4b-1 — Platform support sessions: design

Status: draft for approval (issue #20). Parent spec: [PWA platform design](2026-12-29-pwa-platform-design.md) §11, slice 4. Slice 4a is merged. Slice 4b is split into three: **4b-1 (this document)**, 4b-2 (home summaries) and 4b-3 (off-site backups, PWA and locale audit tests, pilot runbook).

## Intent

A platform admin sometimes has to look at a tenant's data to help them. Today there is no way to do that without database access. This slice adds a time-boxed, reasoned, read-only **support session** and a fixed set of audited read routes, so support never needs a database shell and every look is on record.

## Goals

- A platform admin opens a support session for one tenant with a reason and an expiry, and can end it early.
- While a session is active the admin reads a fixed list of tenant resources through `/platform/support/sessions/:sessionId/...` routes.
- Every support read writes one `support.read` audit row carrying the tenant, the session and the platform admin, in the same transaction as the read.
- The admin PWA has a start form, a session banner with a countdown, and read-only screens for the listed resources.
- Tenant staff can see support access in their own audit view (rows already carry `tenant_id`).

## Non-goals

- Any write through a support session (no impersonation, no staff token for a platform admin).
- Reading the whole API: only the resources listed below, added one by one later.
- Notifying tenants by email or in-app message (the audit row is the record).
- Mapping platform identity to tenant permissions or roles. Platform identity is never a tenant role.

## Anti-goals

- A support read that succeeds without an audit row. If the audit write fails, the read fails.
- A support session usable after expiry or end, on another tenant, or by another admin.
- A write path hidden behind a "read" route.

## Constraints

- Authorization stays by permission key for staff. Platform routes use `@PlatformRoute()`; sessions are owned by the platform admin who opened them.
- Logging binds every actor and every outcome: opening, ending and each denied use of a session are audited too.
- All instants are UTC; the client converts for display.
- No new tables: `support_session` and `audit_event.support_session_id` exist (migration 0001). A migration may add a CHECK and an index (see Data).
- Media bytes and other uploaded files are not readable through support (metadata only).

## Approaches

1. **Dedicated read-only routes** under `/platform/support/...`. Small, explicit surface; each new screen needs its own route.
2. **Impersonation**: a read-only staff-shaped token for the session. All screens come for free, but it needs a made-up permission set for a platform user, which breaks "platform identity is never a tenant role", and widens the security surface.
3. **Hybrid (chosen)**: dedicated routes that are thin wrappers calling the existing tenant read services with a synthesized actor context built from the session. The surface stays explicit, no read logic is duplicated.

Chosen: 3.

## Design

### Session lifecycle

| Route | Purpose |
| --- | --- |
| `POST /platform/support/sessions` | body `{tenantId, reason, durationMinutes}`; `reason` 10–500 chars; `durationMinutes` 5–240 (default 60). Returns the session with `expiresAt` (UTC). Audit `support.session.started`. |
| `GET /platform/support/sessions` | the caller's sessions, newest first, with `state` (`active`, `ended`, `expired`). |
| `POST /platform/support/sessions/:id/end` | sets `ended_at`; idempotent. Audit `support.session.ended`. |

A session is **active** when `ended_at is null and expires_at > now()` (database clock). Another admin's session is a `404`. At most 3 active sessions per admin (`409 too_many_sessions`). A session cannot be extended; open a new one.

### Reads

All under `/platform/support/sessions/:sessionId/` and `GET` only:

- `tenant` — tenant summary: name, status, created, location and active user counts.
- `locations`, `users` — as the tenant sees them in Team (no password hashes, no tokens).
- `visits?from&to&status&locationId` and `visits/:id` — as the front desk sees them.
- `audit` and `audit/:id` — the tenant's technical audit trail, same filters and cursor.

Each handler runs one platform transaction: (1) load the session and require it active and owned by the caller, otherwise `403 support_session_inactive` (audited, see below); (2) write `support.read` with `action_detail` in `after` (the resource and filters, never the response body); (3) `SET LOCAL transaction_read_only = on`; (4) call the existing read service with a synthesized `Actor` (`tenantId` from the session, empty permission set, no location) and the tenant set in `app.tenant_id`. Step 3 makes any accidental write fail at the database, in addition to the routes being `GET` only. The read services already filter by `tenantId` explicitly, so the platform role's all-tenant visibility is not relied on.

A denied use (unknown, ended, expired or foreign session) writes `support.read.denied` against the session's tenant when the session exists and belongs to the caller, and a tenantless row otherwise.

### Data

No new tables. Migration 0013 adds `CHECK (ended_at is null or ended_at >= created_at)`, an index `(platform_user_id, created_at desc)` and a partial index on active lookups if the planner needs it (decide at implementation by `EXPLAIN`). `audit_event.support_session_id` is set on every row written through a session.

### Admin PWA

- `/admin/support` — list of the admin's sessions and the start form (tenant picker from the tenant list, reason, duration).
- A session banner on every support screen: tenant name, reason, countdown, an "End session" button. At expiry the screens show a "session ended" state and stop fetching.
- `/admin/support/:sessionId` with tabs: Overview, Locations, Users, Visits (list and detail), Audit. All read-only; no forms.
- Strings in TR/EN/ES; visual language follows the existing admin screens (and `docs/PARITY.md` gets a short entry).

### Errors

`403 support_session_inactive` (ended, expired, not yours — same body so a foreign session id does not leak), `404` for an unknown session id on lifecycle routes, `409 too_many_sessions`, `400` validation. Platform tokens only; staff tokens get `401` on every route.

## Testing

- Integration: start/end/list lifecycle; reason and duration validation; session limit; expired and ended sessions deny; another admin's session denies; each read route returns tenant A data only and writes exactly one `support.read` row with the session id; a denied use writes `support.read.denied`; a write attempted inside the read transaction fails (read-only); staff token rejected on all routes; the tenant's own audit view shows `support.*` rows; audit-coverage matrix lists every mutating route.
- Unit: session state function; synthesized actor has no permissions.
- Admin Vitest: start form, banner countdown and expiry state, read-only screens.
- E2E: provision a tenant, open a support session, view visits and audit, end the session, expect the read to be denied afterwards.

## Docs to update in the same change

`docs/FLOWS.md` (platform flow and support diagram), `docs/ERD.md` (support session rules), `docs/PLAN.md` (4b-1 coverage), `docs/WORKFLOW.md` if the audit action list is documented there, `docs/PARITY.md` (admin support screens), `README.md` (admin PWA section).

## Left to the builder

Exact column and filter parity of each read response with the staff versions (reuse the existing contract schemas); the choice of the partial index; wording of the TR/EN/ES strings (follow existing admin copy).

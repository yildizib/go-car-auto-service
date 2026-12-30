# Slice 3e — Amendments and audit view: design

Status: approved and implemented on branch `codex/feature/amendments-audit-16` (permission-only policy and universal logging included). Parent spec: [PWA platform design](2026-12-29-pwa-platform-design.md) §11, slice 3. Slice 3 parts 3a–3d are merged; **3e (this document)** closes slice 3. Flows: FLOWS F12 (amend) and F15 (view audit); data: ERD section D.

## Intent

A closed visit and a delivered vehicle are locked. Real data still contains mistakes (a mistyped plate, a wrong odometer). This slice lets an authorized person correct them with a mandatory reason, keeps the old value, and shows every technical event in an audit view for authorized people.

## Goals

- **Amend a delivered vehicle** (a vehicle with at least one closed visit): `plate`, `vin`, `make`, `model`, `year`. Permission `vehicle.amend_delivered`.
- **Amend a closed visit**: `resultSummary`, `odometerKm` / `odometerUnavailableReason` (still exactly one of the two), `pendingItemsReason`. Permission `visit.amend_closed`, and the user's location must match the visit's location like every other visit write.
- Each amendment needs a reason (trimmed, 1–500 characters) and the record `version` (optimistic lock). It stores `before_data`, `after_data` and the reason in `record_amendment`, updates the current row, and writes a localized timeline event and the technical audit rows in the **same transaction**.
- **Audit view** (`audit.read`): list with filters (time range, actor, action, record, location), newest first, keyset pagination; detail with before/after, reason, actor, request ID. Layout follows the prototype "Denetim İzi": list on the left, detail on the right, one column on narrow screens.
- **Every action is logged.** Besides the row-change audit that already covers all writes: a denied access attempt (any route) writes `access.denied`, and opening the audit view writes `audit.view`.
- Policy is the same everywhere: permission keys only, never role names. Tenant Admin holds the permissions by default (protected role); a Tenant Admin can grant them to Chief or any role in the role editor and the screens follow.

- **Refactor first (part 0): permissions are the only authorization input.** A role is just a named set of permissions; code never branches on a role name or on the `protected_admin` flag to allow or deny a business action. The review found the code is already close: every staff and tenant-admin controller carries `@RequirePermissions`, the guard reads the permission set, and the staff UI uses `can(...)`. What remains is made explicit and enforced by tests (see Design, "Part 0").
- **Logging binds everyone**: every actor (staff of any role, Tenant Admin, platform admin, support session, system CLI) and every outcome (success, denial, login and failure). No role or permission set bypasses the audit.

## Non-goals

- Amending operations, checklist items, parts, photos or customer data. Operations and parts stay locked after closure; a photo can already be voided only while the visit is open and there is no post-closure photo change in V1.
- Amending canceled visits (nothing is delivered; they stay immutable).
- Audit export, retention rules, audit of every ordinary read, platform audit view (platform support reads keep their own flow).
- Undo of an amendment. A further amendment can restore a value; history keeps both.

## Anti-goals

- A silent edit: any change to a locked row without an amendment row, a timeline event and an audit row.
- Losing the old value: the original is always recoverable from `before_data`; per-visit snapshots (`plate_snapshot`, `customer_name_snapshot`) are never rewritten, so history shows the plate as it was at that visit.
- A bypass usable outside the amendment code path (a normal update to a closed visit must still fail).
- Role-name checks, or an audit entry readable by another tenant.
- Secrets or the national ID in audit JSON (already stripped by the trigger).

## Approaches considered

1. **Chosen (A): in-place amendment with an explicit, narrow lock exception.** The current row is updated; `record_amendment` keeps before/after. The visit lock trigger allows an update only when the transaction sets `app.amendment = 'on'` (via `set_config(..., true)`, transaction local) **and** the visit is `closed` **and** only the amendable columns (plus `version` and `updated_at`) changed. Everything else keeps failing at the database level. Fewest read-path changes.
2. Rejected (B): layered amendments (originals never touched; reads overlay the newest amendment). Cleaner theory, but every list, search and history read must merge layers; too heavy for V1.
3. Rejected (C): split into audit view first and amendments later. It leaves locks as they are for a slice and gives no shorter path to value.
4. **Chosen (D1): denied attempts are written in a separate transaction** after the failed one rolls back, so the log survives the rollback. Rejected (D2): log denials only to the application log; that is not tenant-visible and not append-only.
5. **Chosen (E1): audit only the audit-view open** (list requests with no cursor; paging does not repeat it). Rejected (E2): audit every read; it floods the log and hides real events.

## Design

### Data (migration `0011_amendments`)

- `record_amendment` as in the ERD: `id`, `tenant_id`, `visit_id` or `vehicle_id` (CHECK: exactly one), `before_data`, `after_data`, `reason` (CHECK non-blank), `actor_user_id`, `occurred_at`. Composite FKs to `(tenant_id, id)`. RLS by tenant like other tenant tables; `REVOKE UPDATE, DELETE` from the app roles; the generic `audit_row_change` trigger attached.
- Replace `reject_update_when_visit_not_open()` with a version that allows the amendment exception described above. The vehicle lock stays in the service (`vehicle_locked` on the ordinary `PATCH`), and the amendment endpoint is the only path that edits a delivered vehicle; a trigger on `vehicle` is not needed because the ordinary update never reaches those columns for a delivered vehicle.
- `record_history` gets no schema change; new event codes `visit.amended`, `vehicle.amended` (data: field names, before, after, reason). Vehicle events carry the amended vehicle's id as subject and no `visit_id`; the vehicle history lists them.
- Audit view reads `audit_event` (no new table). Add index `(tenant_id, subject_type, subject_id, occurred_at)` for the record filter; the existing `(tenant_id, occurred_at, action)` serves time and action filters.

### API

- `POST /visits/:id/amendments` and `POST /vehicles/:id/amendments`. Body: `version`, `reason`, and the changed fields only (at least one, and each must actually differ). `201` with the updated record and the amendment.
- Errors: `403` missing permission or location; `404` other tenant; `409 version_conflict`; `409 visit_not_closed` (open or canceled visit); `409 vehicle_not_delivered` (no closed visit; use the ordinary edit); `409 vin_taken`; `400` empty reason, no change, or odometer rule broken.
- `GET /audit` (`audit.read`): query `from`, `to` (UTC), `actorId`, `action` (exact, or prefix with `*`), `subjectType`, `subjectId`, `locationId`, `cursor`, `limit` (default 50, max 200). Response items carry `actorName` (joined at read time) and the technical fields; times are UTC ISO with `Z`. `GET /audit/:id` returns the detail. A request without `cursor` writes `audit.view` (with the filters as `after_data`).
- Denied amendment (missing permission or location): the generic `access.denied` from Part 0 applies; a closed-state rejection (`409`) is a business error and is not an access denial. Plain `404` for other tenants is not logged as a tenant event (no tenant context to write to).

### Staff PWA

- The visit detail of a closed visit and the vehicle card show an "Amend" action only when the user holds the permission (and location for visits). The form shows current and new values side by side, a required reason, and a confirm button. Timeline events and the vehicle history render `visit.amended` / `vehicle.amended` with field list.
- New "Audit" nav item shown with `audit.read`; without it the route shows a permission callout (replacing the prototype's "only Tenant Admin" wording). Strings in TR/EN/ES.
- Parity: the audit screen is compared with the prototype and the verdict is added to `docs/PARITY.md`, at desktop and phone widths.

### Part 0 — permission-only policy and universal logging (refactor)

Review result (grep of `apps/server/src` and `apps/staff/src`): no authorization decision reads a role name. Role names appear only in the default-role seed (`permissions-catalog.ts`), and `protectedAdmin` appears in `AdminGuardService` (last-admin lockout guard), `RolesService` (the protected role's rights cannot be reduced), tenant provisioning (assigning the first admin) and the role form (read-only display). These are lockout safeguards, not access checks, and stay; the rule is written down so it stays true. Work in this part:

1. **Route coverage test.** A unit test walks every Nest route handler and fails when a route has neither `@RequirePermissions` nor an explicit public or platform marker (today the guard is class-level on some controllers and method-level on others, and auth and platform controllers mix public routes; the test makes the intent explicit and catches future omissions). The explicit markers `@Public()` and `@PlatformRoute()` already exist; session routes that need a token but no permission go in a short allowlist inside the test.
2. **No role-name branching.** A source scan test fails if `apps/server/src` or `apps/staff/src` compares against a role name (`'Tenant Admin'`, `'Chief'`, `'Reception'`, `'Technician'`) outside the seed file, or reads `protectedAdmin` outside the allowed lockout files.
3. **Permission matrix integration test.** For a representative route per permission, a role holding only that permission succeeds and a role without it gets `403`; granting the permission to a custom role changes the result immediately (no cache, no re-login). This is the generic version of the "Chief gets amendment rights" case.
4. **Generic denial logging.** The permission guard writes `access.denied` (permission, route, method; never bodies) for every `403` from a missing permission or location, in a separate transaction that survives the rollback. This replaces the amendment-only `amendment.denied` from the earlier draft: amendments are one case of the same rule. Failed logins are already audited.
5. **Audit coverage matrix test.** For every mutating route, one test table asserts that a successful call leaves an `audit_event` row with the acting user (or platform admin) and the request ID, and that a rolled-back call leaves none. Tables without a row-change trigger (`tenant`, `platform_admin`, `permission_definition`) are covered by the explicit workflow audit writes (provisioning, platform auth); the matrix proves it.
6. **Permission-tied UI.** The staff UI already gates actions with `can(...)`; the new Amend actions and the Audit nav item follow the same helper, and the sidebar test is extended to a role with a custom permission set.

## Testing

- DB: lock exception works only with the flag, only on `closed`, only on amendable columns; `record_amendment` immutability, RLS, exactly-one constraint, audit trigger.
- Integration (two tenants, two locations): amend visit and vehicle happy paths; atomicity (a forced failure leaves no amendment, timeline or audit row); stale version; open and canceled visit; vehicle without a closed visit; missing permission and wrong location write `access.denied`; permission granted to the Chief role takes effect immediately; cross-tenant `404`; audit list filters, pagination, tenant isolation, `audit.view` written once per opening; secrets never in audit JSON.
- Staff unit tests for the forms, permission-gated actions and the audit screen; an e2e flow (amend the plate and odometer of a closed visit, see old and new values in the audit detail, Chief without permission sees no action, then granted); visual parity at both widths.

## Docs to update in the same change

`docs/PLAN.md` (slice 3e paragraph, acceptance, and the permission-only and universal-logging rule), `AGENTS.md` is not changed, `docs/FLOWS.md` (F12, F15 with the denied and view events), `docs/ERD.md` (amendment constraints, new index, event codes), `docs/WORKFLOW.md` (test row), `docs/PARITY.md`, `README.md` only if configuration changes (none expected).

## Left to the builder

Exact column list returned by `GET /audit`; reason length limits beyond 1–500; how the denial hook is placed in the guard/interceptor chain; pagination cursor encoding.

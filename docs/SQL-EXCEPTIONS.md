# PostgreSQL SQL exception register

Vehicle search uses the existing PostgreSQL `ILIKE` QueryBuilder pattern with escaped wildcard characters and bound search parameters on the verified tenant manager; fixed `regexp_replace` aligns VIN matching with the whitespace-insensitive VIN uniqueness constraint. Delivery detection is a tenant-scoped QueryBuilder existence check and the vehicle write uses a TypeORM pessimistic row lock. Association detail uses fixed UTC `to_char` QueryBuilder projections to retain database microseconds that JavaScript Dates cannot represent. GE-202 adds no native runtime statement or new database role grants. See `server/test/vehicle-postgres.integration.ts`.

The default server data path is a TypeORM entity repository or QueryBuilder obtained from the current transaction's `EntityManager`. A native statement is allowed only when a PostgreSQL-specific security, transaction, or concurrency invariant cannot be expressed safely through that path. Run it with parameters on the same role-scoped `QueryRunner`; do not make an alternate connection or interpolate request values into SQL identifiers.

For each retained runtime statement, record its source file, purpose, why the equivalent TypeORM API is insufficient, parameterization and role, and the integration test that protects its invariant. Review the generated SQL of TypeORM lock/query-builder operations before classifying them as equivalent. A server PR updates this register or explicitly reports that it adds no native SQL.

GE-209 adds a fixed statement in `server/src/adapters/persistence/permissions/orm-permission-security.ts`. It binds the destination ID and changes transaction-local `app.location_id` only for `visit.transfer` and a destination authorized by `tenant_has_permission('visit.create', ...)`. TypeORM repository methods cannot update this PostgreSQL setting used by RLS. The verified staff transaction preserves the tenant, actor, and request; the visit repository holds the tenant administration lock, closes the source before switching, and rechecks the staff session before inserting at the destination. See `server/test/appointment-postgres.integration.ts` for authorization, per-location audit, concurrency, and rollback.

`server/src/adapters/persistence/visit/visit.repository.ts` uses a fixed `array_agg` QueryBuilder expression to project successor IDs in visit detail without multiplying handover rows. The correlated query runs under the same verified tenant role and checks tenant, vehicle, and `previousVisitId`; ID values are cast to text before they cross the JSON boundary. The same PostgreSQL suite verifies both link directions in the transfer response and subsequent detail reads.

| Category | Status and reason | Verification owner |
| --- | --- | --- |
| RLS policies, audit triggers, constraints, indexes, and grants in versioned migrations and role-provisioning CLI | PostgreSQL DDL has no entity CRUD equivalent. Schema synchronization and automatic runtime migrations remain disabled. | GE-013–GE-015 retain migration, role, RLS, and audit upgrade tests. |
| `server/src/adapters/persistence/orm/tenant-scope.ts`: transaction-local RLS/audit settings, membership/location security functions, read-only transaction mode, and pooled-connection cleanup | PostgreSQL transaction/session settings and the existing security-definer predicates have no TypeORM repository operation. The shared tenant QueryRunner uses parameterized values, explicit READ COMMITTED and a single verified-manager capability; it proves cleanup or fail-closed eviction without private driver APIs. The outcome wrapper distinguishes confirmed commit/rollback from ambiguous outcomes for file-backed writes. | `server/test/orm-tenant.integration.ts` and the existing RLS/audit suites. |
| `server/src/adapters/persistence/staff-auth/orm-scope.ts` and `orm/tenant-scope.ts`: staff context selection and write guard | Migration `1800000000013-StaffContext.ts` provides fixed security-definer functions that return only the authenticated staff session's choices and recheck its active membership/location before ordinary writes. These operations must read protected global identity rows that the tenant role cannot access through repositories. Calls bind parameters on the verified staff or tenant transaction; the write guard runs before business work on the same EntityManager. | `server/test/staff-context.integration.ts` and `server/test/runtime-bootstrap.integration.ts`: role separation, selection, revocation, lock-wait expiry and required capability grants. |
| `server/src/adapters/persistence/staff-context/read.ts` and `orm/tenant-scope.ts`: authenticated tenant reads | Migration `1800000000014-StaffContextRead.ts` adds the fixed boolean security-definer predicate `tenant_staff_read_allowed(text,bigint)`. Its parameterized call on the verified read-only tenant manager checks the current session and selected tenant/location without exposing global identity rows to the tenant role. Business reads must also check the operation's permission on that manager. The predicate checks current committed state; it does not serialize an in-flight read with a concurrent revocation. | `server/test/staff-context.integration.ts`: read-only scope, session revocation, role grants and historical migration upgrade. |
| `server/src/adapters/persistence/orm/tenant-scope.ts`: tenant staff identity creation and credential reset | Migration `1800000000015-TenantUserAdministration.ts` adds fixed `tenant_create_user(text,text,timestamptz,text)` and `tenant_reset_user_password(bigint,text,timestamptz)` functions. Parameterized calls execute in the verified tenant write transaction after administration serialization and permission checks. Protected global identity, actor and session writes cannot use ordinary tenant-role repositories. Reset is scoped to a membership and refuses identities belonging to another tenant; credentials are hashed before invocation. | `server/test/staff-context.integration.ts`: tenant user creation, temporary credential lifecycle, session revocation, audit redaction, last-admin protection and role grants. |
| `server/src/adapters/persistence/orm/tenant-scope.ts`: tenant settings read and write | Migration `1800000000016-TenantSettings.ts` provides fixed `tenant_settings_read()` and `tenant_settings_update(bigint,text,text)` security-definer capabilities, without granting tenant-role access to the root tenant table. Calls run on the verified manager with fixed SQL and bound update parameters after `tenant.settings` authorization. The update checks the active location, version, supported locale and transaction audit metadata, limits changes to name/locale and uses the existing audit trigger. Reprovision the tenant role after migration; runtime startup checks the capability grants. | `server/test/tenant-settings.integration.ts` and `server/test/staff-context.integration.ts`: denied root-table access, tenant isolation, version conflicts, rollback, audit, permissions and authenticated HTTP. |
| `server/src/adapters/persistence/audit-inspection/audit.repository.ts`: audit filter and timestamp expressions | The verified read-only tenant QueryBuilder uses PostgreSQL `jsonb_typeof` and fixed top-level JSON key extraction for the allowed old/new value filters, with parameterized substring terms. Only `status`, `name`, and `display_name` string values are searchable. The fixed UTC `to_char` projection preserves database microseconds that would be lost when TypeORM hydrates timestamps as JavaScript Dates. Both list and detail retain the tenant event predicate, RLS and `audit.read`; no new table grants or native connection are required. | `server/test/audit-inspection-real-http.integration.ts`: tenant and location scope, allowed filter projection, exact microsecond round trip, ordering and permission checks. |
| `server/src/adapters/persistence/visit/visit-timeline.repository.ts`: timeline timestamp and seek expressions | The verified tenant QueryBuilder uses fixed UTC `to_char` to preserve audit timestamps' microseconds, which TypeORM's JavaScript Date hydration cannot represent. A parameterized PostgreSQL tuple comparison in `HAVING` seeks grouped actions by exact timestamp and bigint event ID after tenant and visit scoping. Tenant, visit, request and time predicates are bound parameters. Visit visibility and both permissions reuse the existing visit repository; no native statement or new grant is added. | `server/test/visit-timeline-postgres.integration.ts`: authenticated scope, grouped requests, equal-time insertion, cross-location access, UTC precision and redaction. |
| `server/src/adapters/persistence/operations/operation.repository.ts`: operation, checklist and part timestamp projections | Fixed UTC `to_char` projections preserve PostgreSQL microseconds that TypeORM's JavaScript Date hydration would lose. The QueryBuilders use verified repositories on the tenant transaction, with bound tenant, visit and operation scopes and existing RLS and permissions; no native connection or new grant is added. | `server/test/runtime-bootstrap.integration.ts`: operation and checklist precision; `server/test/operations-persistence.integration.ts`: authenticated part list and mutation responses with UTC timestamps, tenant/location scope and audit attribution. |
| `server/src/adapters/persistence/platform-tenants/orm-platform-directory.ts`: platform directory and initial tenant provisioning | Migration `1800000000019-PlatformTenantDirectory.ts` defines fixed directory and atomic creation capabilities. Directory metadata and initial tenant/identity creation require protected global rows, and an active tenant membership cannot exist before its own bootstrap. The separate verified directory role uses bound parameters on a single transaction-bound QueryRunner; the capabilities validate the platform session and administrator before returning directory metadata or creating new tenant records. Existing tenant business data and ordinary tenant authorization remain outside this boundary. The adapter checks the role, clears pooled session state and returns the result only after commit and successful cleanup. | `server/test/platform-directory.integration.ts`: restricted role, session revocation, initial provisioning and duplicate-login rollback. |
| `server/src/adapters/persistence/orm/runtime-sources.ts`: role identity and privilege inspection | PostgreSQL role flags, schema ownership, table grants, and security-definer function grants are catalog privileges, not mapped business rows. The fixed catalog queries must not expose credentials and must reject wrong or overprivileged runtime roles. | `server/test/orm-tenant.integration.ts` role separation cases. |
| `server/src/adapters/persistence/support-read/orm-support-read.ts`: audited support scope | The factory records the privilege-verified support source; each checked-out QueryRunner also checks fixed `current_user` against its expected role before invoking only the parameterized `support_tenant_summary` function for business data. PostgreSQL session identity, transaction control, and `DISCARD ALL` cleanup have no entity CRUD equivalent. A response remains hidden until COMMIT and cleanup succeed; uncertain outcomes poison the source. | `server/test/orm-support-read.integration.ts`: restricted role, forged source, commit/cleanup failures and concurrent poison handling. |
| `server/src/adapters/persistence/support-sessions/orm-support-sessions.ts`: support-session lifecycle | Migration `1800000000021-SupportLifecycle.ts` provides a fixed parameterized capability for open/list/end, with platform-session proof, ownership, audit metadata and post-lock expiry checks. Protected global session rows cannot be accessed with ordinary tenant repositories. The distinct verified lifecycle source uses transactional role checks and cleanup; results are not returned before commit and successful cleanup. Audited tenant summaries retain their separate capability. | `server/test/support-lifecycle.integration.ts` and `server/test/support-sessions-real-http.integration.ts`: lifecycle, tenant binding, committed audit, expiry, end and audit failure. |
| `server/src/adapters/persistence/permissions/orm-permission-security.ts`: tenant grant authorization and audit context | On the verified tenant transaction, fixed `current_setting`/`set_config` calls read or temporarily set audit context; parameterized `tenant_has_permission` enforces the security-definer predicate, and a parameterized transaction advisory lock serializes administration. PostgreSQL GUCs, security functions and advisory locks have no equivalent repository operation. | `server/test/orm-permission-media.integration.ts`: revoke/regrant, tenant isolation, revocation during upload and last-admin race. |
| `server/src/adapters/persistence/media/orm-media-scope.ts` and `media-lock.ts`: upload authorization and per-key locking | On the verified tenant transaction, fixed GUC reads verify the tenant and active location; parameterized admin advisory lock, `tenant_has_permission`, and media-key advisory lock preserve authorization and uploader/reconciler lock order. These PostgreSQL transaction/security operations have no repository equivalent. | `server/test/orm-permission-media.integration.ts`: post-lock revocation, shared key-lock visibility, forged/escaped manager denial and ambiguous outcomes. |
| `server/src/adapters/persistence/media/orm-visit-media-upload-catalog.ts`: intake upload transaction | The catalog reuses the scoped session, admin-lock, permission, location and media-key capabilities. The location predicate is rechecked after the admin lock through `orm-media-scope.ts`. A verified QueryBuilder uses a fixed UTC `to_char` projection to retain microseconds in replay responses; input predicates are bound parameters. Repositories insert the asset and link in the same transaction and a visit row lock serializes replay with closure. | `server/test/visit-media-catalog.integration.ts`: replay, concurrency, scope and rollback. |
| `server/src/adapters/persistence/media/scoped-visit-media.ts`: intake list and content metadata | The verified tenant QueryBuilder joins the scoped link and asset and uses a fixed UTC `to_char` projection to preserve microseconds; tenant, visit, link, status and purpose predicates are bound parameters. Authorization uses the existing staff-read and permission capabilities; no storage key appears in the returned DTO. | `server/test/visit-media-catalog.integration.ts`: authenticated HTTP, content integrity and isolation. |
| `server/src/adapters/persistence/media/orm-media-worker.ts`: restricted reconciliation boundary | The worker's own QueryRunner uses fixed role/privilege catalog inspection and `DISCARD ALL`, starts READ COMMITTED, takes the parameterized media-key advisory lock and invokes only parameterized `media_key_is_referenced(text)`. TypeORM cannot express PostgreSQL privilege inspection, connection settings, advisory locking or the security-definer predicate as ordinary entity CRUD. | `server/test/orm-permission-media.integration.ts`: denied extra grants and overloads, missing function grant, reference/orphan handling, concurrent upload, fail-closed worker cleanup and source poisoning during an awaited reference query before file removal. |
| `server/test/legacy/`: historical direct PostgreSQL implementations | Test-only fixtures for historical migration and adapter comparison coverage; excluded from the production build and image. This is not a runtime SQL exception. Production imports of these fixtures are forbidden. | Historical migration suites, staff/platform adapter comparison suites, and the architecture boundary guard. |
| `server/src/adapters/persistence/platform-auth/provision-platform-admin.ts`: offline owner verification, enrollment lock and audit context | The separately invoked operator uses one owner-scoped TypeORM transaction. Its fixed role/ownership catalog check, transaction advisory enrollment lock and parameterized audit `set_config` statements are PostgreSQL-specific. Ordinary actor, administrator, challenge and session operations use the transaction manager's repositories/QueryBuilder, including administrator-first locking and version increments. It is never an API provider. | `server/test/platform-operator.integration.ts`: bootstrap/rotation, session/challenge revocation, metadata and audit redaction; architecture checks reject dynamic native SQL. |
| `server/src/adapters/persistence/postgres-health.ts`: readiness probe | Fixed `SELECT 1` on the verified tenant source's checked-out QueryRunner probes connection availability without reading any business table or needing tenant context. It cannot use an entity lookup as a tenant-independent health probe. | `server/test/postgres-health.spec.ts` and assembled runtime/container readiness checks. |

The verified appointment repository (`server/src/adapters/persistence/appointment/appointment.repository.ts`) uses fixed PostgreSQL `to_char(... AT TIME ZONE 'UTC', ...)` projections for scheduled and lifecycle timestamps, and bound `timestamptz` casts for scheduled-time writes and date filters. TypeORM's JavaScript Date hydration cannot preserve database microseconds. QueryBuilder operates on the existing transaction-bound verified manager; all input values remain parameters, and tenant/location policies and operation permissions remain in force. `server/test/appointment-postgres.integration.ts` verifies exact offset-bearing timestamp round trips, date filtering, server metadata, version conflicts and scheduled-state transitions.

The intake repository (`server/src/adapters/persistence/intake/intake.repository.ts`) uses the same fixed UTC `to_char` projection for the persisted visit creation time. The existing verified read and write managers, TypeORM repositories and pessimistic row locks handle intake and appointment conversion; no new native runtime statement, schema migration or role grant is needed. `server/test/appointment-postgres.integration.ts` verifies the persisted visit and appointment timestamp agreement, current ownership, location and state conflicts, concurrency, audit and atomic rollback.

The visit repository (`server/src/adapters/persistence/visit/visit.repository.ts`) reuses the fixed UTC `to_char` projection and bound `timestamptz` filter casts to preserve microseconds. A single verified QueryBuilder detail statement reads the visit and its ordered handovers together; the projection excludes sensitive optional personal fields. Open edits use verified repositories and vehicle-first pessimistic locks. No new native runtime statement, migration or role grant is needed. `server/test/appointment-postgres.integration.ts` covers tenant/location boundaries, historical visibility, exact opening-time filters, redaction, permission and version conflicts.

GE-305 extends fixed UTC `to_char` projections to deletion timestamps in `appointment/appointment.repository.ts`, `customer/customer.repository.ts`, `vehicle/vehicle.repository.ts`, `media/scoped-visit-media.ts` and `tenant-administration/scoped-roles-locations.ts` under `server/src/adapters/persistence/`. JavaScript `Date` hydration truncates PostgreSQL microseconds. The expressions reference fixed columns on scoped QueryBuilders, with request values bound separately and the existing verified tenant role and location rules in force. Restricted PostgreSQL HTTP lifecycle tests in `appointment-postgres.integration.ts`, `customer-postgres.integration.ts`, `vehicle-postgres.integration.ts`, `visit-media-catalog.integration.ts` and `staff-context.integration.ts` cover returned deletion metadata and scopes. Operations and parts reuse the existing operation repository's timestamp projection.

Do not interpret this table as approval for broad raw SQL in future features. Each surviving runtime exception needs a specific source location and regression test; test-only legacy implementations cannot authorize a runtime exception.

## Audited support summary capability

Migration `1800000000011-SupportReadCapability.ts` adds the fixed
`support_tenant_summary(text,bigint,uuid,timestamptz)` security-definer function. The
separately provisioned support role has schema usage and this function's
execute privilege only; it has no business-table or sequence access. The
function validates a raw platform access token by hashing it inside PostgreSQL,
derives the administrator and tenant from the matching rows, and locks administrator, platform session, then support session before checking expiry using the
wall clock. The application supplies the audit event time; the function rejects
non-finite times or times more than five minutes from the post-lock database
clock. This bounds untrusted timestamp skew and fails closed after an excessive
lock wait. It returns only the tenant summary and inserts one support-read
audit event in the same transaction. Callers must bind parameters, keep the
bearer token out of application and PostgreSQL statement/parameter logs, and
return the summary only after a successful commit. The separate support role
prevents its database credential from reading or changing stored token hashes;
the platform-auth role retains its existing session-update privileges and is a
separate trust boundary.

Migration `1800000000012-SupportLockOrder.ts`, delivered by GE-022, replaces the function in place, preserving its existing owner and grants while enforcing that order. The preliminary token lookup identifies only the lock target; the locked session must still match the hashed token and administrator. GE-015 integrates this migrated capability.

The fixed function is a PostgreSQL-specific exception: an ordinary RLS-scoped
repository cannot read the support session or append the privileged audit event
as the support role. `server/test/support-read.integration.ts` exercises role
separation, principal proof, transactional audit and expiry after a lock wait.
GE-107 exposes the fixed audited summary through the support-session HTTP module. Migration rollback is unsafe;
revoke function execution and apply a reviewed forward fix. Provision the
support role after migrations with `provision-support-role.js` using a distinct
role, secret and the other four role names and secrets; the API source wiring
was delivered by GE-015.

## Staff authentication transaction capability

`server/src/adapters/persistence/staff-auth/orm-scope.ts` uses fixed native
statements only for PostgreSQL role/column/sequence/function privilege checks,
`DISCARD ALL` on the checked-out connection, transaction-local `set_config`
values, and the restricted `record_authentication_event` function. TypeORM
repositories cannot express session settings, catalog privileges, connection
reset, or the privileged audit function. The staff role cannot read tenant
business rows or insert directly into the audit table. Actor, request, action,
and application-server event-time values are parameters; request values never
become identifiers or SQL fragments. Ordinary user and session reads/writes in
`orm-store.ts` use the verified transaction manager's repositories and
QueryBuilder, including row locks. The membership security function is checked
again in a fresh READ COMMITTED statement after the user or session lock is
acquired, so a membership revoked during a lock wait cannot authorize the
request. Function privileges are checked by exact signature. The old
`staff-auth/store.ts` implementation is retained only under `server/test/legacy/`
for reference and historical tests.

`server/test/staff-auth-orm.integration.ts` checks the restricted role, wrong
grants, active membership, lock targets and waits, session replay/revocation,
global audit scope, rollback, and pooled-connection cleanup.
`server/test/orm-architecture.spec.ts` limits imports and native statements to
the fixed capability and rejects runtime access to the test-only legacy adapter.

## Platform authentication transaction capability

`server/src/adapters/persistence/platform-auth/orm-platform-scope.ts` retains
fixed, parameterized PostgreSQL statements on the verified platform-role
QueryRunner for role and privilege catalog inspection, transaction-local
`set_config` values, `DISCARD ALL` connection cleanup and the restricted
`record_platform_authentication_event` function. These PostgreSQL security and
session operations have no TypeORM repository equivalent. Ordinary account,
MFA challenge, session and limiter-expiration access uses the scoped manager's
repositories and QueryBuilder, with explicit pessimistic locks and
`SKIP LOCKED` for bounded cleanup.

The same scope retains the parameterized `platform_auth_rate_limit` conditional
`INSERT ... ON CONFLICT ... DO UPDATE` statement: its atomic fixed-window
increment, expiry reset and saturation guard cannot be represented by the
TypeORM conflict builder's excluded-column replacement without losing updates.
The role can write only its provisioned platform tables; addresses are HMACed
before persistence. `server/test/orm-platform-auth.integration.ts` verifies
role and privilege drift, generated lock targets, audit redaction and rollback,
replay, lock-wait expiry, pooled cleanup, rate limiting and a comparison with
the TypeORM conflict builder. The legacy `pg` adapters are isolated under
`server/test/legacy/` for comparison and historical tests.

For MFA verification, the scoped adapter uses a candidate challenge lookup only to
identify the administrator, lock that administrator first and then reselect and
lock the challenge by token and administrator. This matches factor rotation's
lock order; challenge expiry and consumption are checked after lock waits. The
ORM uses TypeORM pessimistic locks. A poisoned platform source refuses new
capabilities and commits; its destruction waits for checked-out scopes to clean
up so a separately confirmed commit is not reclassified as a failure.

For refresh, current-session reads and sign-out, the scoped ORM adapter
uses READ COMMITTED and identifies the candidate
administrator from the token without treating that lookup as authorization.
It locks the administrator first, then reselects and locks the session with its
current token and administrator ID. Current-session reads use a shared session
lock; refresh and sign-out use an update lock. This preserves immediate account
inactivation and rotation checks while matching administrator provisioning's
lock order. The ORM uses TypeORM pessimistic locks.

GE-022's migration replaces GE-021's original session-first locking with
administrator-then-session-then-support order and post-lock token/session
revalidation. `server/test/support-read.integration.ts` covers concurrent
support reads, administrator deactivation, session rotation/revocation and
support ending, along with historical upgrade and audit visibility.

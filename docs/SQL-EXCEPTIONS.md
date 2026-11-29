# PostgreSQL SQL exception register

The default server data path is a TypeORM entity repository or QueryBuilder obtained from the current transaction's `EntityManager`. A native statement is allowed only when a PostgreSQL-specific security, transaction, or concurrency invariant cannot be expressed safely through that path. Run it with parameters on the same role-scoped `QueryRunner`; do not make an alternate connection or interpolate request values into SQL identifiers.

For each retained runtime statement, record its source file, purpose, why the equivalent TypeORM API is insufficient, parameterization and role, and the integration test that protects its invariant. Review the generated SQL of TypeORM lock/query-builder operations before classifying them as equivalent. A server PR updates this register or explicitly reports that it adds no native SQL.

| Category | Status and reason | Verification owner |
| --- | --- | --- |
| RLS policies, audit triggers, constraints, indexes, and grants in versioned migrations and role-provisioning CLI | PostgreSQL DDL has no entity CRUD equivalent. Schema synchronization and automatic runtime migrations remain disabled. | GE-013–GE-015 retain migration, role, RLS, and audit upgrade tests. |
| `server/src/adapters/persistence/orm/tenant-scope.ts`: transaction-local RLS/audit settings, membership/location security functions, read-only transaction mode, and pooled-connection cleanup | PostgreSQL transaction/session settings and the existing security-definer predicates have no TypeORM repository operation. The shared tenant QueryRunner uses parameterized values, explicit READ COMMITTED and a single verified-manager capability; it proves cleanup or fail-closed eviction without private driver APIs. The outcome wrapper distinguishes confirmed commit/rollback from ambiguous outcomes for file-backed writes. | `server/test/orm-tenant.integration.ts` and the existing RLS/audit suites. |
| `server/src/adapters/persistence/orm/runtime-sources.ts`: role identity and privilege inspection | PostgreSQL role flags, schema ownership, table grants, and security-definer function grants are catalog privileges, not mapped business rows. The fixed catalog queries must not expose credentials and must reject wrong or overprivileged runtime roles. | `server/test/orm-tenant.integration.ts` role separation cases. |
| `server/src/adapters/persistence/permissions/orm-permission-security.ts`: tenant grant authorization and audit context | On the verified tenant transaction, fixed `current_setting`/`set_config` calls read or temporarily set audit context; parameterized `tenant_has_permission` enforces the security-definer predicate, and a parameterized transaction advisory lock serializes administration. PostgreSQL GUCs, security functions and advisory locks have no equivalent repository operation. | `server/test/orm-permission-media.integration.ts`: revoke/regrant, tenant isolation, revocation during upload and last-admin race. |
| `server/src/adapters/persistence/media/orm-media-scope.ts` and `media-lock.ts`: upload authorization and per-key locking | On the verified tenant transaction, fixed GUC reads verify the tenant and active location; parameterized admin advisory lock, `tenant_has_permission`, and media-key advisory lock preserve authorization and uploader/reconciler lock order. These PostgreSQL transaction/security operations have no repository equivalent. | `server/test/orm-permission-media.integration.ts`: post-lock revocation, shared key-lock visibility, forged/escaped manager denial and ambiguous outcomes. |
| `server/src/adapters/persistence/media/orm-media-worker.ts`: restricted reconciliation boundary | The worker's own QueryRunner uses fixed role/privilege catalog inspection and `DISCARD ALL`, starts READ COMMITTED, takes the parameterized media-key advisory lock and invokes only parameterized `media_key_is_referenced(text)`. TypeORM cannot express PostgreSQL privilege inspection, connection settings, advisory locking or the security-definer predicate as ordinary entity CRUD. | `server/test/orm-permission-media.integration.ts`: denied extra grants and overloads, missing function grant, reference/orphan handling, concurrent upload, fail-closed worker cleanup and source poisoning during an awaited reference query before file removal. |
| Existing direct `pg` runtime calls in staff/platform authentication, permissions/audit, and media | Transitional code, **not** a permanent exception. GE-015 must replace normal row access with scoped repositories or QueryBuilder. | GE-015 adapter review and full regression suite. |
| Advisory locks, security-definer calls, atomic rate limits, and specialized row locks | Provisional only. GE-015 must first try TypeORM's transaction-bound APIs and retain a native statement only with a specific concurrency/security reason and test. | GE-015 per-statement review and PostgreSQL race tests. |

Do not interpret this table as approval for broad raw SQL in future features. After GE-015, replace the transitional and provisional rows with specific source locations and test references for each surviving exception.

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

Migration `1800000000012-SupportLockOrder.ts` replaces the function in place, preserving its existing owner and grants while enforcing that order. The preliminary token lookup identifies only the lock target; the locked session must still match the hashed token and administrator. GE-015 waits for GE-022 before wiring this capability.

The fixed function is a PostgreSQL-specific exception: an ordinary RLS-scoped
repository cannot read the support session or append the privileged audit event
as the support role. `server/test/support-read.integration.ts` exercises role
separation, principal proof, transactional audit and expiry after a lock wait.
There is no HTTP support endpoint in this change. Migration rollback is unsafe;
revoke function execution and apply a reviewed forward fix. Provision the
support role after migrations with `provision-support-role.js` using a distinct
role, secret and the other four role names and secrets; API source wiring belongs
to GE-015.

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
request. Function privileges are checked by exact signature. The transitional
`staff-auth/store.ts` retains the same parameterized post-lock function check
on its existing transaction until GE-015 removes the legacy `pg` adapter.

`server/test/staff-auth-orm.integration.ts` checks the restricted role, wrong
grants, active membership, lock targets and waits, session replay/revocation,
global audit scope, rollback, and pooled-connection cleanup.
`server/test/orm-architecture.spec.ts` limits imports and native statements to
the fixed capability. GE-015 owns runtime wiring and removal of the
transitional `pg` adapter.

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
the TypeORM conflict builder. The legacy `pg` adapters remain transitional
until GE-015 switches the runtime and removes ordinary SQL CRUD.

For MFA verification, both adapters use a candidate challenge lookup only to
identify the administrator, lock that administrator first and then reselect and
lock the challenge by token and administrator. This matches factor rotation's
lock order; challenge expiry and consumption are checked after lock waits. The
ORM uses TypeORM pessimistic locks; the legacy adapter's parameterized SQL
remains transitional until GE-015. A poisoned platform source refuses new
capabilities and commits; its destruction waits for checked-out scopes to clean
up so a separately confirmed commit is not reclassified as a failure.

For refresh, current-session reads and sign-out, both the scoped ORM adapter and transitional
`platform-auth/platform-auth.ts` use READ COMMITTED and identify the candidate
administrator from the token without treating that lookup as authorization.
They lock the administrator first, then reselect and lock the session with its
current token and administrator ID. Current-session reads use a shared session
lock; refresh and sign-out use an update lock. This preserves immediate account
inactivation and rotation checks while matching administrator provisioning's
lock order. The ORM uses TypeORM pessimistic locks; the legacy adapter's
parameterized SQL remains transitional until GE-015.

GE-021's support function currently locks session then administrator. A
concurrent support read and administrator operation that locks administrator
then session can deadlock; PostgreSQL aborts one transaction without returning an
unaudited result. GE-015 must add a reviewed migration that uses
administrator-then-session-then-support lock order, revalidates token and
session after locking, and tests concurrent support reads, refresh and
administrator deactivation before this path is wired to the API.

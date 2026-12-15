# GE-211 — delivery record

[Issue #37](https://github.com/yildizib/go-car-auto-service/issues/37) | [Plan](plan.md) | [Tasks](tasks.md) | [Historical ledger](../../TASKS-HISTORY.md#ge-211--deliver-reasoned-locked-record-amendments)

The first API slice starts from the GE-209 merge, `5a7decfa7bfd2c8b82d89dcf2239c69cb39e92e6`. `POST /api/v1/visits/{id}/amend` corrects the result summary of a closed visit using `visit.read`, `visit.amend_closed`, the visit's actual location, an expected version, and a mandatory reason. It preserves the original closure time and handovers, and commits the update and trigger audit together.

- The restricted-role HTTP/PostgreSQL regression verifies missing and blank reasons, insufficient permissions, wrong location and tenant, stale or open records, ordinary edit rejection, the unchanged closure and handovers, and the audit actor, request, reason and before/after values. Injected audit failure leaves the closed visit unchanged.
- TypeScript build, formatting, and lint passed. The server unit suite passed (167 tests); the full PostgreSQL 16.10 integration suite passed (291 tests in 48 suites). Documentation checks passed (5 tests and 75 Markdown files).

### Closed visit preview increment

`POST /api/v1/visits/{id}/amend/preview` checks the same permissions, selected location, closed state and version as submit. It compares the current result summary with the normalized proposal in the existing PostgreSQL read-only staff transaction; it does not require a reason or reserve the version.

The authenticated PostgreSQL test checks read access, amendment permission, tenant and location, stale versions, validation, and the OpenAPI response. Two successful previews leave visit detail and audit history unchanged; both preview request IDs have no audit events.

Build, formatting, lint, 168 server unit tests and documentation checks passed. The full PostgreSQL 16.10 suite passed (292 tests in 48 suites) on a fresh instance after the initial run returned `ECONNRESET` in a vehicle authorization test. No code changed between those two runs.

### Delivered vehicle amendment increment

`POST /api/v1/vehicles/{id}/amend/preview` compares the existing and proposed master data in a read-only transaction. `POST /api/v1/vehicles/{id}/amend` rechecks authorization, version and delivered state under the vehicle lock and requires a reason. Both routes require `vehicle.read` and `vehicle.amend_delivered` at an assigned active location in the vehicle's tenant. Historical visit snapshots and customer associations remain intact.

The restricted-role PostgreSQL test checks missing permission and reason, stale versions, tenant and location denial, an unchanged preview with no audit event, and an unchanged vehicle after injected audit failure. Competing submissions return one `200` and one `409`. The successful event has the actor, request ID, reason and before/after master data.

Server build, formatting, lint, 169 unit tests and all 293 PostgreSQL integration tests in 48 suites passed.

### Android amendment increment

Eligible staff can open the amendment from a closed visit or delivered vehicle detail, review server-returned current and proposed values, supply a reason, and explicitly confirm. An HTTP `409` discards the comparison and requires reloading the record. Unconfirmed submit outcomes require a reload and are not replayed. The closed visit remains closed and the delivered vehicle remains locked for ordinary edits.

- Flutter formatting, analysis, layer checks, 275 tests and `flutter build apk --debug --no-pub` passed. Four widget tests cover the two comparison and confirmation flows and reload after conflict.
- Android 17 (Pixel 10a emulator) ran all four success/conflict scenarios against the real HTTP API and disposable PostgreSQL 16.10. The successful confirmations returned `200`; in conflict scenarios a separate API write advanced the compared version before confirmation, and the Android requests returned `409`. Reload displayed the competing value. Staff context and text input were supplied by the test harness. PostgreSQL verified exactly one audit event for each successful update, with the winning value and reason.

Fixed-candidate clean-checkout gates and final delivery acceptance remain pending.

Before PR: record the fixed head, fetched base, sequential Reviewer, Tester, local CI and QA evidence, and acceptance under the [workflow](../../WORKFLOW.md).

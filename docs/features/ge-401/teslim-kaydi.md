# GE-401 — delivery record

[Issue #42](https://github.com/yildizib/go-car-auto-service/issues/42) | [Plan](plan.md) | [Tasks](tasks.md) | [Historical ledger](../../TASKS-HISTORY.md#ge-401--run-complete-security-and-data-acceptance-suite)

## Local acceptance snapshot — 2026-12-15

- Fetched `origin/develop`: `246c98cfbd63cee23adcd974f42dce222dc719f1`.
- Local source `HEAD`: `cff466ffb698847708f22889738e73a502eb3c33`. The acceptance run uses the fetched base with an uncommitted overlay of seven server integration tests and `client/test/appointment_localization_test.dart`. The other 679 tracked server and client files matched the fetched base byte for byte. Unrelated working-tree changes are excluded.
- Overlay SHA-256: `cdcabb74dfcc28f5ee125d02708242650f86af1e392dfb8a64da92292c536293`. Hash input: for each overlay file in lexicographic path order, its repository-relative path, a NUL byte, and its contents.

### Acceptance evidence

| Task | Scenario evidence |
| --- | --- |
| T1 — API and authorization | Runtime inventory: 140 routes and 1,072 HTTP observations on the baseline. Added coverage for five success paths and 37 authorization gaps. `runtime-bootstrap.integration.ts` verifies concurrent `bigint` creation and cross-instance HTTP reads without precision loss. |
| T2 — UTC and lifecycle | `appointment-postgres.integration.ts` simulates client clock skew using HTTP `Date` headers and compares UTC business-row and audit timestamps. `appointment_localization_test.dart` was also run in Istanbul and New York runtime time zones: 8/8 tests passed in each. The two-zone run simulated the device environment. |
| T3 — audit, deletion and restoration | `runtime-bootstrap.integration.ts` checks that every auditable table in the current schema has an enabled canonical row trigger. Existing integration suites exercise transaction rollback, audit redaction, support reads and concurrent single-visit conversion. The role and template HTTP suites verify that protected delete requests leave the record and audit history intact. The template and media suites verify the same for restore conflicts. The appointment suite verifies that PostgreSQL prevents hard deletion of a historical handover. |

### Combined local checks

Shared Flutter checks passed with Flutter 3.50.1 and Dart 3.14.0:

| Directory | Commands | Result |
| --- | --- | --- |
| `client/` | `flutter pub get --enforce-lockfile`; `dart format --output=none --set-exit-if-changed lib test platform/lib`; `flutter analyze --no-pub` | Passed |
| `client/` | `flutter test --no-pub -r expanded` | 289/289 passed |
| `client/` | `python3 tool/check_boundaries.py`; `python3 tool/test_boundaries.py` | Boundary check passed; 6/6 checker tests passed |
| `client/platform/` | `flutter pub get --enforce-lockfile`; `flutter analyze --no-pub` | Passed |

Server checks with Node.js 22.19.0, npm 10.9.3, PostgreSQL 16.10, and Docker 29.10.1:

| Directory | Commands | Result |
| --- | --- | --- |
| `server/` | `npm ci`; `npm run format:check`; `npm run lint` | Passed |
| `server/` | `npm test` | 173/173 passed in 39 suites, including `orm-architecture.spec.ts`. Coverage: 95.55% lines and 89.59% branches (minimums: 80% and 70%). |
| `server/` | `npm run build`; `docker build --tag go-electric-server:ge401-acceptance.oizxfk .` | Production TypeScript and container builds passed. |
| `server/` | `npm run test:integration` with disposable PostgreSQL | 332/332 passed in 48 suites, including `foundation-security.integration.ts`: migrations, RLS, permissions and atomic audit with two tenants. The PostgreSQL container was removed after the run. |
| `server/` | `npm audit` | 0 vulnerabilities. |
| Repository root | Locked docs-tool install and moderate audit; `python3 tools/test_check_docs.py`; `python3 tools/check_docs.py` | 0 vulnerabilities; 5/5 checker tests passed; 75 Markdown files and 23 Mermaid diagrams passed. |

Android packaging and device smoke checks are outside this shared-source run; no physical Android result is claimed.

The overlay changes no executable production lines, so changed-line coverage has no denominator and no new production SQL exception applies. The server's existing domain and use-case coverage gate still applies and passed.

### Delivery gates

The first fixed candidate (`bf326e6c84b22e034c5e380b9f18f3ae22642bfb`) passed client and documentation CI, but server CI reported 330/332 integration tests. The appointment test compared process timestamps to the PostgreSQL container clock and failed on a 2 ms skew. The session-expiry test waited only for the database clock; the response was `403` instead of `401`. The correction measures appointment bounds on the server process clock and releases the blocked write only after expiry on both clocks. The expected `401` and unchanged rows/audit assertions are retained. Both affected PostgreSQL suites passed twice (26/26 each); the corrected candidate requires its own clean-checkout server validation.

Before PR: record full head and fetched base SHAs, independent Reviewer and Tester evidence, applicable local CI executor commands/results, QA evidence assessment and PO acceptance. Failed or missing applicable gates block the PR; revalidate if head or base changes. See [Workflow](../../WORKFLOW.md).

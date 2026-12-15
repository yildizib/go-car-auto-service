# GE-404 — delivery record

[Issue #45](https://github.com/yildizib/go-car-auto-service/issues/45) | [Plan](plan.md) | [Tasks](tasks.md) | [Historical ledger](../../TASKS-HISTORY.md#ge-404--verify-pilot-and-close-the-v1-implementation-backlog)

## One-tenant, one-location local pilot — 2026-12-16

The isolated checkout used merged `develop` at `fa3eabf762fe13d1b5a64a03222217396f220e45`. GE-401, GE-402 and GE-403 were closed. Docker Compose started the production API image against disposable PostgreSQL 16.10. The HTTP pilot populated the empty environment through the production platform and staff APIs, passing **30/30 expected HTTP responses**. The test harness was local-only; the application source and tracked test assertions did not change.

| Scope | Verified result |
| --- | --- |
| Separate platform administration | Bootstrapped a platform administrator with the offline operator command and signed in through the password challenge and real TOTP verification (`200` each). The empty tenant directory gained exactly one tenant through provisioning (`201`). The platform token was denied access to staff customers (`401`), and the staff token was denied the platform directory (`401`). |
| First tenant administrator | Signed in with the one-time password (`200`); tenant selection was blocked (`403`) until the mandatory password change (`200`). The context API listed exactly one tenant and one location, and explicit selection returned `200`. |
| Appointment to service delivery | Created the customer, linked vehicle and appointment (`201` each). A `10:30 +03:00` appointment returned the matching `07:30 UTC` instant. Intake preview allowed conversion (`200`); intake created the linked open visit (`201`) and the appointment read back as converted. The administrator recorded an operation (`201`) and closed the visit with pickup (`200`). The visit retained the result summary and both handovers. |
| Histories and audit | Customer and vehicle histories returned the same closed visit, location and closure time (`200` each). The closure timeline (`200`) attributed both the visit and pickup audit events to the tenant administrator. PostgreSQL confirmed one tenant, one location, one converted appointment, one closed visit and two closure audit rows. |
| Platform support | Opened a time-bounded support session (`201`), read the authorized tenant summary (`200`), and ended the session (`201`). PostgreSQL confirmed one `support.read` audit row. |

This was a local API pilot. The separate Android screen and emulator evidence remains in [GE-402](../ge-402/teslim-kaydi.md), and actual-environment and physical-device acceptance remains in [GE-406 / #127](https://github.com/yildizib/go-car-auto-service/issues/127). Disposable pilot resources were removed.

## Backlog and inventory review

- Reconciled **64 issue and 13 PR links** in the project documentation with GitHub. None were missing. GE-401, GE-402 and GE-403 issues were closed; PRs #125, #126 and #128 had merged into `develop`, and all three merge commits were ancestors of the pilot base. Reviewed their local CI records. At audit time, the only open issues were GE-404 and the final environment/device group (#127 and #123); no unrelated local delivery blocker was open.
- Queried `/api/v1/openapi.json` from the production API in disposable Docker: **115 paths, 139 HTTP operations**. Matched **28 representative HTTP method/path pairs** across all [17 screen flows](../../FLOWS.md):

| Flows | Matched API surface |
| --- | --- |
| F1–F6 | Staff authentication and selection, appointment, customer/vehicle, capture provenance, intake, visit list/detail. |
| F7–F12 | Published templates and operations, free operations, media and parts, closing/cancellation, customer/vehicle history, visit/vehicle amendments. |
| F13–F17 | Template publication, users/roles/locations, audit, platform MFA/directory, trash and restoration. |

The flow matrix establishes representative HTTP surface coverage, not a repeat of all Android UI or error-path scenarios. F4's capture route covers persisted provenance; physical camera behavior is GE-405.

- Compared the consolidated [ERD](../../ERD.md#e-complete-database-schema-single-diagram) with the migrated PostgreSQL catalog: all **33 documented application tables** exist, with no undocumented application tables. The additional `migrations` table belongs to TypeORM. This was a table-inventory comparison; constraint and behavior evidence remains in the integration suites.
- Updated the [API contract inventory](../../API-CONTRACT.md) to remove the stale statement that implemented operations were future work. Registered-device Apple distribution and production release actions remain outside the local delivery.

Before PR: record full head and fetched base SHAs, independent Reviewer and Tester evidence, applicable local CI executor commands/results, QA evidence assessment and PO acceptance. Failed or missing applicable gates block the PR; revalidate if head or base changes. See [Workflow](../../WORKFLOW.md).

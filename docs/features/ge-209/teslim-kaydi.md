# GE-209 — delivery record

[Issue #34](https://github.com/yildizib/go-car-auto-service/issues/34) | [Plan](plan.md) | [Tasks](tasks.md) | [Historical ledger](../../TASKS-HISTORY.md#ge-209--deliver-linked-visits-across-locations)

Implementation started on the Android M1 merge, `e93a0ce86d78af0d0b1505c372a71a022cd2868b`. The first slice opens an existing predecessor from visit detail and preserves its actual service location. A Flutter regression test covers opening a closed predecessor at another location.

### Transfer API increment

`POST /api/v1/visits/{id}/transfer` closes the source with pickup and opens a linked destination with drop-off in one transaction. The selected location must be the actual source. The transaction checks source read/close and destination create authorization, keeps both actual locations, and uses one request ID for four audit events.

- The authenticated PostgreSQL test in `server/test/appointment-postgres.integration.ts` covers cross-tenant, wrong-source, missing source close or destination create permission, unassigned and inactive destination, malformed input, and OpenAPI. Two concurrent calls yield one `200` and one `409`. An injected destination drop-off failure leaves the source open with its original version and no pickup, successor, or transfer audit events. The successful response preserves the original location and closure time and returns the linked successor and both handovers.
- Server formatting, lint, build, and the full unit suite passed (166 tests). `npm run test:integration` passed on disposable PostgreSQL 16.10 (290 tests in 48 suites); the transfer regression also passed in isolation. Documentation checks passed (5 tests, 75 Markdown files).

### Android transfer form increment

The form lets eligible staff choose another assigned location, enter both handovers and destination intake, and review the details before confirming. The client sends the source version under the current staff context, opens the returned destination detail, and offers its predecessor link. A conflict or unconfirmed result requires a fresh source read before retrying.

- Flutter tests passed (270), including review without submission, the normalized request body, destination and predecessor detail, and conflict handling without replay. Flutter analysis and the layer boundary check passed.
- Android 17 (Pixel 10a emulator): an APK built with `flutter test -d emulator-5572` passed the transfer smoke against the real HTTP API and a disposable PostgreSQL 16.10 database. The review showed both locations, confirmation opened the destination with its drop-off, and opening its predecessor showed the closed source at its original location. A separate database assertion verified both stored locations and statuses, the predecessor link, and transfer reason. The staff credential and source visit were seeded as test fixtures.

### Linked history increment

Visit detail projects both directions and the record's actual location. Customer and vehicle history follow links outside the current filtered list using the same staff context and keep both records read-only. Going back preserves the original history page.

- The PostgreSQL integration suite passed (290 tests in 48 suites), including the forward ID in the transfer response and both directions on independent detail reads.
- The full Flutter suite passed (271 tests), including a linked history widget regression for location labels, visit-specific snapshots, and read-only navigation. Formatting, analysis, layer checks, and `flutter build apk --debug --no-pub` passed. Server formatting, lint, build, and 166 unit tests passed.
- On the Android 17 emulator, a closed-only customer history read from real HTTP/PostgreSQL returned just the source. The forward link opened the open destination at its own location, the previous link returned to the closed source, and Back restored the filtered list. The test seeded the transfer through the API and used a test timeline service.

Before PR: record the fixed head, fetched base, sequential Reviewer, Tester, local CI and QA evidence, and acceptance. Follow the single-agent, Android-only [workflow](../../WORKFLOW.md).

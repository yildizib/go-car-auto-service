# GE-309 — delivery record

[Issue #41](https://github.com/yildizib/go-car-auto-service/issues/41) | [Plan](plan.md) | [Tasks](tasks.md) | [Historical ledger](../../TASKS-HISTORY.md#ge-309--complete-service-work-actor-audit-and-restore-integration)

### Media and grouped timeline

Started from `b736c5ceb6ddeed0907208dc35cf5078c1e72a4e` after GE-305 merged. The restricted PostgreSQL HTTP fixture verifies that a photo-only operation and its media link appear once in the same visit timeline group with the initiating actor and exact UTC event time. The idempotent upload replay adds no audit event; the foreign tenant cannot read that group. A different staff actor restores the media link, and the timeline exposes the restore only after `history.read` is granted. The restore remains a single trigger-generated event.

The same fixture closes the visit through the HTTP lifecycle endpoint, rejects another image-link restore with `409`, preserves the deleted link and verifies that the rejected request has no timeline group.

### Operation, part and checklist lifecycle

The restricted HTTP fixture in `test/operations-persistence.integration.ts` checks operation and part creation, edits, voids and restore with tenant and location boundaries, concurrent versions and trigger audit rollback. A staff administrator reads another location's timeline and sees each successful part and operation lifecycle action exactly once, attributed to its writer, with the same UTC timestamp as the persisted record. A canceled visit rejects restore without resurrecting the operation or part.

Two staff actors update a published checklist snapshot with the operation and item versions. Each successful update yields one request group with the item change and the parent operation version change. Wrong-location, missing-permission and stale changes are rejected. The staff timeline shows `pending`, `done` and `not_applicable`; it omits the free-text reason. Android localizes those status values. Successful maintenance writes refresh the active timeline using its existing filters.

| Flow | HTTP and audit evidence | Android / shared Flutter evidence |
| --- | --- | --- |
| F7: published revision, item status/reason, maintenance note | [Operations contract](../../API-CONTRACT.md#service-visits); `operations-http.integration.ts`, `operations-persistence.integration.ts`, `visit-timeline-postgres.integration.ts` | `maintenance_operation_test.dart`, `maintenance_operation_transport_test.dart`, `visit_timeline_widget_test.dart` |
| F8: note-only or photo-only free operation, edit and void | [Free operation and trash contract](../../API-CONTRACT.md#operation-trash); `operations-persistence.integration.ts`, `visit-media-catalog.integration.ts` | `free_operation_widget_test.dart`, `maintenance_operation_test.dart`, `maintenance_operation_transport_test.dart`, `operation_contribution_widget_test.dart` |
| F9: part add/edit/void, private image preview/upload/link/void, restore | [Parts](../../API-CONTRACT.md#operation-parts) and [media contract](../../API-CONTRACT.md#operation-media); `operations-persistence.integration.ts`, `visit-media-catalog.integration.ts` | `operation_contribution_widget_test.dart`, `visit_media_widget_test.dart`, `tenant_trash_controller_test.dart`, `tenant_trash_transport_test.dart`; GE-305's Android restore smoke |

Production build, formatting and lint passed. The full disposable PostgreSQL 16.10 run passed all 301 tests in 48 suites. An earlier run failed in the operation fixture after concurrent HTTP requests, and a targeted media run reported a connection reset. The affected fixtures now keep one loopback listener active through each test; the subsequent full run passed.

### Android verification

Android exposes operation void only on an open visit at the active location with `operation.void_open`. Confirmation sends the version shown in the selected detail. After success the operation disappears from the panel and the active timeline is refreshed. The operation and its historical associations remain available to the server's versioned trash lifecycle.

All 281 Flutter tests passed, including localized checklist status, versioned operation void, confirmation, list removal and successful-write refresh. Flutter formatting, analysis and layer checks passed.

The Android 17 Pixel 10a emulator read the two-event checklist update group from another location against real HTTP and PostgreSQL 16.10. It displayed the actual worker's name and Turkish status values without the private reason. On the operation's own location, the emulator confirmed void through the Android screen. HTTP trash detail returned the same operation with version `2`, and PostgreSQL recorded exactly one `delete` event for the authenticated actor. The disposable database was removed. No physical device was used.

### Delivery

[PR #122](https://github.com/yildizib/go-car-auto-service/pull/122) merged into `develop` at `e25287187a79978b868ce7f31124c128e4b98265`. GitHub #41 and Beads `ge-309` closed. The merge has base `b736c5ceb6ddeed0907208dc35cf5078c1e72a4e` and head `45038b7dbc77d570f0c16d09ba8e71de13289f77` as its parents and the candidate's exact tree.

The [clean-checkout evidence](https://github.com/yildizib/go-car-auto-service/issues/41#issuecomment-7744821643) records the sequential Reviewer, Tester, local CI and QA passes, 301 PostgreSQL tests, 172 server unit tests, 281 Flutter tests, Android APK, Docker image and documentation checks.

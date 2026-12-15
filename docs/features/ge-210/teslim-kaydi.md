# GE-210 — delivery record

[Issue #36](https://github.com/yildizib/go-car-auto-service/issues/36) | [Plan](plan.md) | [Tasks](tasks.md) | [Historical ledger](../../TASKS-HISTORY.md#ge-210--deliver-customer-vehicle-and-service-history)

The history API projects visits and associations from existing records. The Android client opens service history from the customer and vehicle cards, showing the actual visit location and read-only operation and timeline details.

The fixed head, fetched base, sequential review, Tester, clean local CI, QA evidence assessment and acceptance are recorded in [issue #36](https://github.com/yildizib/go-car-auto-service/issues/36) under the [Android-only workflow](../../WORKFLOW.md).

Verify customer and vehicle entry points, actual locations, prior versus current associations, deleted-reference labels, and read-only operation and timeline drill-down. Verify permission revocation and selection changes clear in-flight and displayed history.

The authenticated integration suite closes an open visit, then checks the closed visit, pickup, operation detail, and grouped audit events from another assigned location. Android smoke uses fixture services to verify navigation, rendering, permission revocation, and read-only work detail. Together with the intake and operation evidence linked from [the task ledger](../../TASKS.md), these checks support the Android M1 internal demo.

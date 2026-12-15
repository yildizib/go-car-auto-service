# GE-208 — delivery record

[Issue #33](https://github.com/yildizib/go-car-auto-service/issues/33) | [Plan](plan.md) | [Tasks](tasks.md) | [Historical ledger](../../TASKS-HISTORY.md#ge-208--deliver-pickup-close-and-cancel)

No delivery candidate or acceptance is recorded. Integrate GE-308 before accepting the pickup lifecycle against the complete note-or-image workflow.

Before PR: record the fixed head and fetched base, separated review, Tester, clean local CI, QA evidence assessment and acceptance in [issue #33](https://github.com/yildizib/go-car-auto-service/issues/33). Apply the current [Android-only workflow](../../WORKFLOW.md).

## Integration checks

- Keep permission checks separate for pickup/close and cancellation. Verify a custom grant and the default Chief role at the assigned location.
- Serialize lifecycle writes with vehicle edits and operation updates. Close and pickup commit together; a stale or concurrent request must not create a duplicate handover.
- Hold the visit lock while checking pending checklist items. Close requires a reason if any remain; cancellation requires its own reason and never writes `closed_at` or a pickup handover.
- Verify that closed and canceled visits block ordinary writes and remain readable in visit history, with the visit's actual location and authorized audit actor information.

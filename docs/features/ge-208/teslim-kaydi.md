# GE-208 — delivery record

[Issue #33](https://github.com/yildizib/go-car-auto-service/issues/33) | [Plan](plan.md) | [Tasks](tasks.md) | [Historical ledger](../../TASKS-HISTORY.md#ge-208--deliver-pickup-close-and-cancel)

Delivered through [PR #117](https://github.com/yildizib/go-car-auto-service/pull/117), merged as `f09a28bd61e37fc8d9e03c9b611e3783dc32a6c6` after GE-308.

The head, fetched base, sequential review, Tester, clean local CI, QA and acceptance are recorded in [issue #33](https://github.com/yildizib/go-car-auto-service/issues/33). Authenticated PostgreSQL tests verified permissions, pending reasons, concurrency, pickup attribution and read-only terminal states. Android 17 emulator smoke verified pickup and cancellation review and confirmation using fixture services.

## Integration checks

- Keep permission checks separate for pickup/close and cancellation. Verify a custom grant and the default Chief role at the assigned location.
- Serialize lifecycle writes with vehicle edits and operation updates. Close and pickup commit together; a stale or concurrent request must not create a duplicate handover.
- Hold the visit lock while checking pending checklist items. Close requires a reason if any remain; cancellation requires its own reason and never writes `closed_at` or a pickup handover.
- Verify that closed and canceled visits block ordinary writes and remain readable in visit history, with the visit's actual location and authorized audit actor information.

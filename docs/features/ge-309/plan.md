# GE-309 — Complete service-work actor, audit, and restore integration

Planned work: [issue #41](https://github.com/yildizib/go-car-auto-service/issues/41); [ledger](../../TASKS.md#ge-309--complete-service-work-actor-audit-and-restore-integration); [historical scope](../../TASKS-HISTORY.md#ge-309--complete-service-work-actor-audit-and-restore-integration). No implementation or acceptance is implied.

## Scope and acceptance

- [ ] Verify operation/checklist/part/media writes and soft deletions produce the single audit stream, grouped timeline, actual actor/time, and correct trash entries without duplicate manual events.
- [ ] Check restore of open-visit child records and rejection after closure or changed location/constraints.
- [ ] Run multi-actor, concurrent edit, cross-location, and two-tenant end-to-end service-work scenarios.
- [ ] Acceptance: every F7–F9 action has matching server authorization, OpenAPI contract, UI state, audit event, and regression test.

## Dependencies

GE-303, GE-305, GE-306, GE-307, GE-308. Dependency PRs must merge before this work can merge. Flows: F7–F9, F15, F17. Follow [product plan](../../PLAN.md), [flows](../../FLOWS.md), [ERD](../../ERD.md), and [quality profile](../../quality-profile.md).

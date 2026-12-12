# GE-303 — Deliver permission-filtered audit timeline

Planned work: [issue #35](https://github.com/yildizib/go-car-auto-service/issues/35); [ledger](../../TASKS.md#ge-303--deliver-permission-filtered-audit-timeline); [historical scope](../../TASKS-HISTORY.md#ge-303--deliver-permission-filtered-audit-timeline). No implementation or acceptance is implied.

## Scope and acceptance

- [ ] Project `AUDIT_EVENT` by visit and request ID into localized, actor/time-stamped timeline entries; redact sensitive before/after fields for ordinary staff.
- [ ] Define timeline list/detail operations and filters in OpenAPI under visit/history permissions; preserve UTC output for device-local display.
- [ ] Build visit timeline states, grouped multirow action detail, and empty/forbidden states in Flutter.
- [ ] Test source-of-truth equality, actor rename/deactivation snapshot, grouped requests, location scope, and no raw secret/sensitive leak.

## Dependencies

For permission-filtered reads, same-tenant cross-location access remains allowed when the relevant permission applies; deny wrong-tenant access and invalid active context.

GE-010, GE-206. Dependency PRs must merge before this work can merge. Flows: F6, F11, F15. Follow [product plan](../../PLAN.md), [flows](../../FLOWS.md), [ERD](../../ERD.md), and [quality profile](../../quality-profile.md).

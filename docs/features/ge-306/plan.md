# GE-306 — Deliver maintenance operation and checklist

Planned work: [issue #31](https://github.com/yildizib/go-car-auto-service/issues/31); [ledger](../../TASKS.md#ge-306--deliver-maintenance-operation-and-checklist); [historical scope](../../TASKS-HISTORY.md#ge-306--deliver-maintenance-operation-and-checklist). No implementation or acceptance is implied.

## Scope and acceptance

- [ ] Implement maintenance `SERVICE_OPERATION` and `OPERATION_CHECKLIST_ITEM` snapshot from a worker-confirmed published revision; mileage only suggests a template.
- [ ] Define create/read/update and checklist item state operations in OpenAPI with `checklist.apply`, `checklist.update`, and open-visit/location authorization.
- [ ] Build template choice, checklist item pending/done/not-applicable states, required reason, general notes, actor/time, and stale-edit feedback.
- [ ] Test published-only selection, frozen labels after template change, per-item actors, invalid not-applicable reason, and closed/wrong-location denial.

## Dependencies

GE-206, GE-301. Dependency PRs must merge before this work can merge. Flows: F7. Follow [product plan](../../PLAN.md), [flows](../../FLOWS.md), [ERD](../../ERD.md), and [quality profile](../../quality-profile.md).

GE-306 owns the shared service-operation contract; coordinate integration with GE-307.

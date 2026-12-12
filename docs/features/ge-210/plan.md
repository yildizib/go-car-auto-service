# GE-210 — Deliver customer, vehicle, and service history

Planned work: [issue #36](https://github.com/yildizib/go-car-auto-service/issues/36); [ledger](../../TASKS.md#ge-210--deliver-customer-vehicle-and-service-history); [historical scope](../../TASKS-HISTORY.md#ge-210--deliver-customer-vehicle-and-service-history). No implementation or acceptance is implied.

## Scope and acceptance

- [ ] Query current and prior vehicle-customer links, visits at actual locations, operations, and permission-filtered audit timeline without a second history table.
- [ ] Define customer/vehicle/visit history read operations and filters in OpenAPI; limit sensitive audit fields by viewer permission.
- [ ] Build customer card, vehicle association history, location-labeled visit history, and operation/timeline drill-down.
- [ ] Test person/company journeys, cross-location read, deleted master references, actor names, and no cross-tenant leakage.

## Dependencies

GE-202, GE-206, GE-303. Dependency PRs must merge before this work can merge. Flows: F11. Follow [product plan](../../PLAN.md), [flows](../../FLOWS.md), [ERD](../../ERD.md), and [quality profile](../../quality-profile.md).

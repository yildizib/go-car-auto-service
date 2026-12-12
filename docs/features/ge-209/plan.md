# GE-209 — Deliver linked visits across locations

Planned work: [issue #34](https://github.com/yildizib/go-car-auto-service/issues/34); [ledger](../../TASKS.md#ge-209--deliver-linked-visits-across-locations); [historical scope](../../TASKS-HISTORY.md#ge-209--deliver-linked-visits-across-locations). No implementation or acceptance is implied.

## Scope and acceptance

- [ ] Close the source visit at location A with transfer reason and open a new `SERVICE_VISIT` at B using `previous_visit_id`; never move the original visit's location.
- [ ] Define transfer/linked-create API actions and authorization for both locations in OpenAPI; reject inactive/unassigned destination or incomplete source state.
- [ ] Build linked-visit navigation and actual-location labels in lists, detail, and history.
- [ ] Test chain integrity, concurrent transfer, immutable source `closed_at`, tenant boundary, and missing B assignment.

## Dependencies

GE-208. Dependency PRs must merge before this work can merge. Flows: F5, F6, F10, F11. Follow [product plan](../../PLAN.md), [flows](../../FLOWS.md), [ERD](../../ERD.md), and [quality profile](../../quality-profile.md).

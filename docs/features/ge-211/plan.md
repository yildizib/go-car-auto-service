# GE-211 — Deliver reasoned locked-record amendments

Planned work: [issue #37](https://github.com/yildizib/go-car-auto-service/issues/37); [ledger](../../TASKS.md#ge-211--deliver-reasoned-locked-record-amendments); [historical scope](../../TASKS-HISTORY.md#ge-211--deliver-reasoned-locked-record-amendments). No implementation or acceptance is implied.

## Scope and acceptance

- [ ] Allow only `visit.amend_closed` or `vehicle.amend_delivered` for the respective record, with mandatory reason, version check, and atomic guarded update plus trigger audit before/after.
- [ ] Define amendment preview/submit operations in OpenAPI; prohibit ordinary edits to closed visits and delivered vehicle master data.
- [ ] Build old/new comparison, reason, confirmation, conflict, and audit-result states.
- [ ] Test absent reason, wrong permission, stale version, immutable original `closed_at`, and complete audit old/new/actor/request data.

## Dependencies

GE-208, GE-210, GE-303. Dependency PRs must merge before this work can merge. Flows: F12. Follow [product plan](../../PLAN.md), [flows](../../FLOWS.md), [ERD](../../ERD.md), and [quality profile](../../quality-profile.md).

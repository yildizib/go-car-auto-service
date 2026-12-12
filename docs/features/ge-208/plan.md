# GE-208 — Deliver pickup, close, and cancel

Planned work: [issue #33](https://github.com/yildizib/go-car-auto-service/issues/33); [ledger](../../TASKS.md#ge-208--deliver-pickup-close-and-cancel); [historical scope](../../TASKS-HISTORY.md#ge-208--deliver-pickup-close-and-cancel). No implementation or acceptance is implied.

## Scope and acceptance

- [ ] Close with result summary, pickup name, authenticated delivering staff, server time, and a reason for pending checklist items; set immutable `closed_at` and lock ordinary writes.
- [ ] Cancel with mandatory reason and no pickup event; authorize close/cancel by permission keys, not role names.
- [ ] Define close/cancel API actions and `VISIT_HANDOVER` pickup response in OpenAPI; build review, pending-item warning, pickup, cancellation, success/conflict states.
- [ ] Test Chief/custom grants, missing reason, concurrent closure, no duplicate pickup, cancellation without `closed_at`, and audit timeline.

## Dependencies

GE-206, GE-306, GE-307. Dependency PRs must merge before this work can merge. Flows: F10. Follow [product plan](../../PLAN.md), [flows](../../FLOWS.md), [ERD](../../ERD.md), and [quality profile](../../quality-profile.md).

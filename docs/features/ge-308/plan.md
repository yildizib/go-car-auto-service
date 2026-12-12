# GE-308 — Deliver replaced parts and operation media links

Planned work: [issue #39](https://github.com/yildizib/go-car-auto-service/issues/39); [ledger](../../TASKS.md#ge-308--deliver-replaced-parts-and-operation-media-links); [historical scope](../../TASKS-HISTORY.md#ge-308--deliver-replaced-parts-and-operation-media-links). No implementation or acceptance is implied.

## Scope and acceptance

- [ ] Implement `OPERATION_PART` and operation `VISIT_MEDIA` links with same-visit constraints, name, positive quantity, optional code, private preview, and no inventory/price/invoice effect.
- [ ] Define part create/update/remove and operation media upload/link/void operations in OpenAPI under work/media permissions; represent removal as audited soft deletion.
- [ ] Complete the free-operation note-or-image invariant and build image preview/progress, part form, operation attachments, void confirmation, and recoverable failure states.
- [ ] Test image-only free operation, invalid quantity, cross-visit/cross-tenant asset link, shared-file retrieval, closed-visit denial, and deleted-link exclusion.

## Dependencies

GE-207, GE-306, GE-307. Dependency PRs must merge before this work can merge. Flows: F7, F8, F9. Follow [product plan](../../PLAN.md), [flows](../../FLOWS.md), [ERD](../../ERD.md), and [quality profile](../../quality-profile.md).

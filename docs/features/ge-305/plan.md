# GE-305 — Deliver tenant trash and restoration

Planned work: [issue #40](https://github.com/yildizib/go-car-auto-service/issues/40); [ledger](../../TASKS.md#ge-305--deliver-tenant-trash-and-restoration); [historical scope](../../TASKS-HISTORY.md#ge-305--deliver-tenant-trash-and-restoration). No implementation or acceptance is implied.

## Scope and acceptance

- [ ] Soft-delete only eligible customer, vehicle, unconverted erroneous appointment, nonprotected role, draft template, and open-visit operation/part/media-link rows. Keep assignment revocation in administration, not trash.
- [ ] Define tenant trash list/detail/delete/restore API operations in OpenAPI under entity permission plus `trash.read`/`trash.restore`; expose deletion actor/time and location where applicable.
- [ ] Build filter, inspection, restore, conflict, and forbidden states; show UTC deletion time locally.
- [ ] Recheck active uniqueness, references, visit state, location, and protected/history constraints atomically; test conflict leaves row deleted and successful restore clears deletion pair, updates editor pair, and audits both actions.

## Dependencies

GE-104, GE-203, GE-301, GE-306, GE-307, GE-308. Dependency PRs must merge before this work can merge. Flows: F9, F13, F17. Follow [product plan](../../PLAN.md), [flows](../../FLOWS.md), [ERD](../../ERD.md), and [quality profile](../../quality-profile.md).

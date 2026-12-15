# GE-307 — Deliver free operations and open-visit updates

In progress: [issue #32](https://github.com/yildizib/go-car-auto-service/issues/32); [ledger](../../TASKS.md#ge-307--deliver-free-operations-and-open-visit-updates); [historical scope](../../TASKS-HISTORY.md#ge-307--deliver-free-operations-and-open-visit-updates). See the [delivery record](teslim-kaydi.md) for the contract and verification status.

## Scope and acceptance

- [ ] Implement free `SERVICE_OPERATION` with short title, a required note at this stage, no operation owner, and actual actor/time on every contribution; GE-308 adds image-only and optional part paths to complete the final note-or-image rule.
- [ ] Define create/read/update operations in OpenAPI under `operation.create`/`operation.update_open`; keep the contract compatible with GE-308's image alternative and validate the current note requirement in the transaction.
- [ ] Build title, note, review, save, edit, and validation states for compact and wide Android layouts.
- [ ] Test note-only, empty-content rejection, concurrent update, open/location permissions, and timeline event; GE-308 tests image-only.

## Dependencies

GE-206. Dependency PRs must merge before this work can merge. Flows: F8. Follow [product plan](../../PLAN.md), [flows](../../FLOWS.md), [ERD](../../ERD.md), and [quality profile](../../quality-profile.md).

Integrate with the shared service-operation contract owned by GE-306; this coordination does not add an issue-declared dependency.

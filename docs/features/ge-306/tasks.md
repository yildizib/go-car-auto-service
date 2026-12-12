# GE-306 — delivery tasks

Issue-declared dependencies: GE-206, GE-301. All rows remain pending; coordinate shared files and contracts before parallel implementation.

| ID | Scope and observable acceptance | Depends on | Status |
| --- | --- | --- | --- |
| T1 | Implement maintenance `SERVICE_OPERATION` and `OPERATION_CHECKLIST_ITEM` snapshot from a worker-confirmed published revision; mileage only suggests a template. | GE-206, GE-301 | Pending |
| T2 | Define create/read/update and checklist item state operations in OpenAPI with `checklist.apply`, `checklist.update`, and open-visit/location authorization. | GE-206, GE-301 | Pending |
| T3 | Build template choice, checklist item pending/done/not-applicable states, required reason, general notes, actor/time, and stale-edit feedback. | GE-206, GE-301 | Pending |
| T4 | Test published-only selection, frozen labels after template change, per-item actors, invalid not-applicable reason, and closed/wrong-location denial. | GE-206, GE-301 | Pending |

Validation and delivery evidence belong in [delivery record](teslim-kaydi.md); follow the current [quality profile](../../quality-profile.md).

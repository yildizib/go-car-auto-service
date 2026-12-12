# GE-211 — delivery tasks

Issue-declared dependencies: GE-208, GE-210, GE-303. All rows remain pending; coordinate shared files and contracts before parallel implementation.

| ID | Scope and observable acceptance | Depends on | Status |
| --- | --- | --- | --- |
| T1 | Allow only `visit.amend_closed` or `vehicle.amend_delivered` for the respective record, with mandatory reason, version check, and atomic guarded update plus trigger audit before/after. | GE-208, GE-210, GE-303 | Pending |
| T2 | Define amendment preview/submit operations in OpenAPI; prohibit ordinary edits to closed visits and delivered vehicle master data. | GE-208, GE-210, GE-303 | Pending |
| T3 | Build old/new comparison, reason, confirmation, conflict, and audit-result states. | GE-208, GE-210, GE-303 | Pending |
| T4 | Test absent reason, wrong permission, stale version, immutable original `closed_at`, and complete audit old/new/actor/request data. | GE-208, GE-210, GE-303 | Pending |

Validation and delivery evidence belong in [delivery record](teslim-kaydi.md); follow the current [quality profile](../../quality-profile.md).

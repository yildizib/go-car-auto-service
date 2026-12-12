# GE-309 — delivery tasks

Issue-declared dependencies: GE-303, GE-305, GE-306, GE-307, GE-308. All rows remain pending; coordinate shared files and contracts before parallel implementation.

| ID | Scope and observable acceptance | Depends on | Status |
| --- | --- | --- | --- |
| T1 | Verify operation/checklist/part/media writes and soft deletions produce the single audit stream, grouped timeline, actual actor/time, and correct trash entries without duplicate manual events. | GE-303, GE-305, GE-306, GE-307, GE-308 | Pending |
| T2 | Check restore of open-visit child records and rejection after closure or changed location/constraints. | GE-303, GE-305, GE-306, GE-307, GE-308 | Pending |
| T3 | Run multi-actor, concurrent edit, cross-location, and two-tenant end-to-end service-work scenarios. | GE-303, GE-305, GE-306, GE-307, GE-308 | Pending |
| T4 | Acceptance: every F7–F9 action has matching server authorization, OpenAPI contract, UI state, audit event, and regression test. | GE-303, GE-305, GE-306, GE-307, GE-308 | Pending |

Validation and delivery evidence belong in [delivery record](teslim-kaydi.md); follow the current [quality profile](../../quality-profile.md).

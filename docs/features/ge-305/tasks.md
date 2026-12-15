# GE-305 — delivery tasks

Issue-declared dependencies: GE-104, GE-203, GE-301, GE-306, GE-307, GE-308. All eight record types have local API evidence. The Android role restore flow has real HTTP emulator evidence.

| ID | Scope and observable acceptance | Depends on | Status |
| --- | --- | --- | --- |
| T1 | Soft-delete only eligible customer, vehicle, unconverted erroneous appointment, nonprotected role, draft template, and open-visit operation/part/media-link rows. Keep assignment revocation in administration, not trash. | GE-104, GE-203, GE-301, GE-306, GE-307, GE-308 | Customer, vehicle, appointment and role deletion and operation void verified; part, draft revision and operation media link deletion reuse existing APIs |
| T2 | Define tenant trash list/detail/delete/restore API operations in OpenAPI under entity permission plus `trash.read`/`trash.restore`; expose deletion actor/time and location where applicable. | GE-104, GE-203, GE-301, GE-306, GE-307, GE-308 | All eight record types verified locally |
| T3 | Build filter, inspection, restore, conflict, and forbidden states; show UTC deletion time locally. | GE-104, GE-203, GE-301, GE-306, GE-307, GE-308 | Flutter checks passed; Android 17 role restore verified against HTTP/PostgreSQL |
| T4 | Recheck active uniqueness, references, visit state, location, and protected/history constraints atomically; test conflict leaves row deleted and successful restore clears deletion pair, updates editor pair, and audits both actions. | GE-104, GE-203, GE-301, GE-306, GE-307, GE-308 | All eight record types verified locally |

Validation and delivery evidence belong in [delivery record](teslim-kaydi.md); follow the current [quality profile](../../quality-profile.md).

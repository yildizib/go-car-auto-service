# GE-404 — delivery tasks

Issue-declared dependencies: GE-401, GE-402, GE-403. Coordinate shared files and contracts before parallel implementation.

| ID | Scope and observable acceptance | Depends on | Status |
| --- | --- | --- | --- |
| T1 | Run the local one-tenant/one-location pilot without hard-coding those limits; verify the core journey from appointment through history and separate platform administration. | GE-401, GE-402, GE-403 | Verified locally |
| T2 | Recheck issue/PR links, merged `develop` state, local CI evidence, open blockers, screen-flow matrix, API inventory, ERD coverage, and documentation consistency. | GE-401, GE-402, GE-403 | Verified locally |
| T3 | Only after explicit resumption, record registered-device iOS/iPadOS distribution with build and device evidence. This deferred check does not block Android. | GE-401, GE-402, GE-403 | Deferred |
| T4 | Leave release branch, tag, production deployment, publication, and `main` merge for a separately authorized release decision. | GE-401, GE-402, GE-403 | Outside local delivery |

Validation and delivery evidence belong in [delivery record](teslim-kaydi.md); follow the current [quality profile](../../quality-profile.md).

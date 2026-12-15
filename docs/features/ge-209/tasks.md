# GE-209 — delivery tasks

Issue-declared dependencies: GE-208. All rows remain pending; coordinate shared files and contracts before parallel implementation.

| ID | Scope and observable acceptance | Depends on | Status |
| --- | --- | --- | --- |
| T1 | Close the source visit at location A with transfer reason and open a new `SERVICE_VISIT` at B using `previous_visit_id`; never move the original visit's location. | GE-208 | API verified locally |
| T2 | Define transfer/linked-create API actions and authorization for both locations in OpenAPI; reject inactive/unassigned destination or incomplete source state. | GE-208 | API verified locally |
| T3 | Build linked-visit navigation and actual-location labels in lists, detail, and history. | GE-208 | Android verified locally |
| T4 | Test chain integrity, concurrent transfer, immutable source `closed_at`, tenant boundary, and missing B assignment. | GE-208 | API verified locally |

Validation and delivery evidence belong in [delivery record](teslim-kaydi.md); follow the current [quality profile](../../quality-profile.md).

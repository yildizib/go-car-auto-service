# GE-204 — delivery tasks

Issue-declared dependencies: GE-202, GE-207. All rows remain pending; coordinate shared files and contracts before parallel implementation.

| ID | Scope and observable acceptance | Depends on | Status |
| --- | --- | --- | --- |
| T1 | Implement Android camera OCR as a candidate only for plate/VIN/odometer, with explicit confirm/correct action; use manual fallback on failure. | GE-202, GE-207 | Pending |
| T2 | Define intake image upload/confirmation and `INTAKE_CAPTURE` provenance contract in OpenAPI; persist candidate, confirmed value, decision, actor, and source asset only after confirmation. | GE-202, GE-207 | Pending |
| T3 | Build Android camera permission, preview, candidate, correction, failed-read and manual entry states. | GE-202, GE-207 | Pending |
| T4 | Test success/correction/failure, invalid odometer, absent VIN, foreign plate, and source image attached to the eventual intake. | GE-202, GE-207 | Pending |

Validation and delivery evidence belong in [delivery record](teslim-kaydi.md); follow the current [quality profile](../../quality-profile.md).

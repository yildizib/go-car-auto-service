# GE-307 — delivery tasks

Issue-declared dependency: GE-206. GE-306 supplies the shared visit operations contract. Acceptance requires an integrated server and Android candidate.

| ID | Scope and observable acceptance | Depends on | Status |
| --- | --- | --- | --- |
| T1 | Implement free `SERVICE_OPERATION` with short title, a required note at this stage, no operation owner, and actual actor/time on every contribution; GE-308 adds image-only and optional part paths to complete the final note-or-image rule. | GE-206 | Implemented, awaiting verification |
| T2 | Define create/read/update operations in OpenAPI under `operation.create`/`operation.update_open`; keep the contract compatible with GE-308's image alternative and validate the current note requirement in the transaction. | GE-206 | Implemented, awaiting verification |
| T3 | Build title, note, review, save, edit, and validation states for compact and wide Android layouts. | GE-206 | Implemented, awaiting verification |
| T4 | Test note-only, empty-content rejection, concurrent update, open/location permissions, and timeline event; GE-308 tests image-only. | GE-206 | Author tests passed, integrated checks pending |

Validation and delivery evidence belong in [delivery record](teslim-kaydi.md); follow the current [quality profile](../../quality-profile.md).

# GE-208 — delivery tasks

Issue-declared dependencies: GE-206, GE-306, GE-307. All rows remain pending; coordinate shared files and contracts before parallel implementation.

| ID | Scope and observable acceptance | Depends on | Status |
| --- | --- | --- | --- |
| T1 | Close with result summary, pickup name, authenticated delivering staff, server time, and a reason for pending checklist items; set immutable `closed_at` and lock ordinary writes. | GE-206, GE-306, GE-307 | Pending |
| T2 | Cancel with mandatory reason and no pickup event; authorize close/cancel by permission keys, not role names. | GE-206, GE-306, GE-307 | Pending |
| T3 | Define close/cancel API actions and `VISIT_HANDOVER` pickup response in OpenAPI; build review, pending-item warning, pickup, cancellation, success/conflict states. | GE-206, GE-306, GE-307 | Pending |
| T4 | Test Chief/custom grants, missing reason, concurrent closure, no duplicate pickup, cancellation without `closed_at`, and audit timeline. | GE-206, GE-306, GE-307 | Pending |

Validation and delivery evidence belong in [delivery record](teslim-kaydi.md); follow the current [quality profile](../../quality-profile.md).

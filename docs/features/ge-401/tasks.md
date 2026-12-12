# GE-401 — delivery tasks

Issue-declared dependencies: GE-107, GE-211, GE-309. All rows remain pending; coordinate shared files and contracts before parallel implementation.

| ID | Scope and observable acceptance | Depends on | Status |
| --- | --- | --- | --- |
| T1 | Run two-tenant/two-location isolation, guessed-ID/direct-repository denial, immediate revocation, last-admin race, version conflicts, and decimal-string `bigint` round trips across concurrent instances; verify every endpoint's API and authorization tests plus the server coverage gate. | GE-107, GE-211, GE-309 | Pending |
| T2 | Verify server UTC metadata with wrong device clock, offset appointment conversion, UTC API output/local display in different device zones, and paired lifecycle actor/time invariants. | GE-107, GE-211, GE-309 | Pending |
| T3 | Verify all auditable row writes, rollback, redaction, support reads, published freeze, protected deletion denial, restoration conflicts, and one-visit-per-appointment uniqueness. | GE-107, GE-211, GE-309 | Pending |
| T4 | Record commands, environment, failures, fixes, and final passing evidence in this task and the issue. | GE-107, GE-211, GE-309 | Pending |

Validation and delivery evidence belong in [delivery record](teslim-kaydi.md); follow the current [quality profile](../../quality-profile.md).

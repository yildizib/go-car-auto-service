# GE-401 — Run complete security and data acceptance suite

Planned work: [issue #42](https://github.com/yildizib/go-car-auto-service/issues/42); [ledger](../../TASKS.md#ge-401--run-complete-security-and-data-acceptance-suite); [historical scope](../../TASKS-HISTORY.md#ge-401--run-complete-security-and-data-acceptance-suite). No implementation or acceptance is implied.

## Scope and acceptance

- [ ] Run two-tenant/two-location isolation, guessed-ID/direct-repository denial, immediate revocation, last-admin race, version conflicts, and decimal-string `bigint` round trips across concurrent instances; verify every endpoint's API and authorization tests plus the server coverage gate.
- [ ] Verify server UTC metadata with wrong device clock, offset appointment conversion, UTC API output/local display in different device zones, and paired lifecycle actor/time invariants.
- [ ] Verify all auditable row writes, rollback, redaction, support reads, published freeze, protected deletion denial, restoration conflicts, and one-visit-per-appointment uniqueness.
- [ ] Record commands, environment, failures, fixes, and final passing evidence in this task and the issue.

## Dependencies

GE-107, GE-211, GE-309. Dependency PRs must merge before this work can merge. Flows: F1–F17. Follow [product plan](../../PLAN.md), [flows](../../FLOWS.md), [ERD](../../ERD.md), and [quality profile](../../quality-profile.md).

Final acceptance also requires GE-204 and GE-209 evidence; this does not alter the issue-declared dependencies.

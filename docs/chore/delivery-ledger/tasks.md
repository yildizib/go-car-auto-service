# Delivery ledger tasks

| ID | Parent | Owner | Criteria | Depends on | Completion evidence | Status |
| --- | --- | --- | --- | --- | --- | --- |
| T1 | — | Architect | K1–K4 | — | [Planning opinion](architecture-opinion.md) approved by PO | Tamamlandı |
| T2 | — | Developer | K1–K4 | T1 | Migration is in the shared integration worktree; Developer reported 71 Markdown files, 23 diagrams and fixture checks passing before the local CI transition. Final validation belongs to the integrated candidate. | Tamamlandı |
| T3 | — | Reviewer | K1–K5 | T2, T10 | Review fixed candidate and record same-commit Architect opinion | Bekliyor |
| T4 | — | Tester | K1–K5 | T3 | Independently verify migration and record local CI approval | Bekliyor |
| T5 | — | Local CI executor | K4, K5 | T4 | Applicable local checks pass on the verified head and current base before PR creation | Bekliyor |
| T6 | — | QA | K1–K5 | T3, T4, T5, T11 | Same-candidate QA PASS using recorded evidence | Bekliyor |
| T7 | — | PO | K1–K5 | T6 | Record final acceptance and candidate | Bekliyor |
| T8 | — | Developer | K1–K5 | T7 | Open and merge PR without hosted builds, close issue, and clean up eligible task branches/worktree with durable evidence | Bekliyor |
| T9 | — | Architect | K5 | T1 | [Accepted local CI delivery policy](../../architecture/adr/0001-local-ci-delivery.md); Architect corrected formatting and reported a clean working-tree whitespace check | Tamamlandı |
| T10 | — | Developer (integration owner) | K1–K5 | T2, T9 | Restage corrected ADR and PO records, validate the staged scope and deliver one fixed candidate in `.worktrees/delivery-ledger-99`, branch `codex/chore/delivery-ledger-99` | Sürüyor |
| T11 | — | Tester | K4, K5 | T5 | Interpret local CI evidence against criteria; record final candidate results | Bekliyor |

Progress: 3/11 leaf tasks.

- T9 reopened on the staged `0321491`-based candidate: the ADR failed `git diff --cached --check`. Architect corrected the source and verified the working-tree whitespace check; final staged verification is with T10.

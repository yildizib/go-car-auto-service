# FIX-001 tasks

| ID | Parent | Owner | Criteria | Depends on | Completion evidence | Status |
| --- | --- | --- | --- | --- | --- | --- |
| T1 | — | Architect | K1–K3 | — | Verified the inherited graph and recommended a scoped approach in the [plan](plan.md). | Complete |
| T2 | — | Developer | K1–K3 | T1 | Apply the approved `test-exclude@7.0.1`-only `minimatch` pin, validate full audit and test parity, and deliver a fixed candidate. Branch `codex/fix/server-dev-dependency-audit-101`, worktree `.worktrees/server-audit-101`. | Complete |
| T3 | — | Reviewer | K1–K3 | T2 | Review the fix and report the same-candidate Architect opinion. | Complete |
| T4 | — | Tester | K1, K2 | T3 | Independently verify dependency graph and representative behavior; record local CI clearance. | Complete |
| T5 | — | Local CI executor | K3 | T4 | Required full local server and documentation checks pass on the fixed candidate. | Complete |
| T6 | — | Tester | K3 | T5 | Interpret local CI evidence for K3. | Complete |
| T7 | — | QA | K1–K3 | T3, T4, T5, T6 | QA PASS on the same candidate without duplicate suite execution. | Complete |
| T8 | — | PO | K1–K3 | T7 | Record final acceptance before publishing. | Complete |
| T9 | — | Developer | K1–K3 | T8 | Open and merge PR to `develop`, close #101, remove eligible task branches and worktree after preserving evidence. | Complete |

Progress: 9/9 leaf tasks. See the [accepted candidate and merge](teslim-kaydi.md#final-acceptance).

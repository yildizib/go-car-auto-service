# Migrate the V1 delivery ledger

Status: approved for implementation, including the local CI transition. Tracking: [#99](https://github.com/yildizib/go-car-auto-service/issues/99). Baseline: `develop` at `0321491`; [PR #98](https://github.com/yildizib/go-car-auto-service/pull/98) is the latest merged product delivery. Before opening #99, GitHub showed 15 open issues and no open PRs on 2026-12-12.

The product owner and delivery roles need a single repo-owned roadmap and a main-task/subtask structure that works from a fresh clone. The [agreed V1 product baseline](../../PLAN.md), GitHub issue scope, and historical evidence stay intact.

| Criterion | Expected outcome | Evidence |
| --- | --- | --- |
| K1 | Roadmap phases in canonical `docs/PLAN.md` have a goal, exit criteria and a task index link. The main index preserves every GE ID and its existing issue, status and evidence. | Tester compares old and new records against the GitHub inventory, before CI. |
| K2 | Open GE work links to an issue plan, a dependency-aware task table and a delivery record. Completed work retains its historical checks and evidence. | Tester checks links, ID uniqueness, open scopes, and preserved history, before CI. |
| K3 | Active project setup and workflow do not depend on OpenSpec or Graphify. Local tool state is ignored; current user changes and archived evidence are preserved. | Tester checks project wiring and ignore behavior from a clean candidate, before CI. |
| K4 | The documentation gate still enforces links, diagrams and planning consistency against the new layout. | Tester verifies the expected validator behavior; local CI runs the locked parser, fixture suite and checker after Tester clearance. |
| K5 | Remove active GitHub Actions CI/CD. A local CI executor records applicable builds and automated check results on the fixed candidate before any PR opens. QA evaluates those results without duplicating the suite. A failed or missing mandatory check blocks the PR. | Tester verifies the new rules, workflow removal and failure path. Local CI executor records candidate, baseline, environment, commands and results. QA assesses the same evidence. |

Do not reinterpret missing historical reports as acceptance failures or fabricate replacement reports. If an issue and the ledger disagree, record the discrepancy and do not mark the work complete until its evidence is reconciled.

## Reconciliation findings

- The ledger contains 56 permanent GE entries: 41 closed GitHub issues and 15 open. The only stale status found in the GE issue comparison was GE-207: the ledger states that PR CI is pending, but [issue #27](https://github.com/yildizib/go-car-auto-service/issues/27) is closed and [PR #98](https://github.com/yildizib/go-car-auto-service/pull/98) merged to `develop` at `0321491` with all four checks successful. Preserve the original test and verification limits alongside the corrected status.
- The current Git tree, root configuration and Git hook registration have shown no active OpenSpec or Graphify dependency. Do not install either tool or delete unrelated/global configuration. Recheck the migration candidate's active project wiring.

## Roadmap

| Phase | Outcome and exit condition |
| --- | --- |
| 0 — Shared foundation | Server, clients, data migrations, authorization, audit, CI and scoped persistence are in place with historical delivery evidence. |
| A — Identity and administration | Staff sign-in and location context, tenant and platform administration, audited support, and shared client baselines are delivered. |
| B — Customer and visit journey | Intake through pickup and history is usable, including manual/camera capture, linked visits and reasoned amendments. |
| C — Service work and record lifecycle | Templates, service operations, parts/media, audit projections, trash and restore work together with actor and state guarantees. |
| 4 — Integration and pilot | Integrated security and data checks, required client packages, device evidence, and VPS backup/restore evidence support the one-tenant, one-location pilot. |

Phases B and C overlap: GE-208 needs GE-306 and GE-307; GE-210 needs GE-303. The first dependency-ready issues are GE-204, GE-303, GE-306, and GE-307. Confirm file and contract ownership before parallel implementation and preserve the original issue dependencies in the migrated ledger.

## Approved delivery decisions

On 2026-12-12 the project owner approved replacing hosted CI/CD with local execution ([ADR 0001](../../architecture/adr/0001-local-ci-delivery.md)). Preserve existing applicable checks, supported build targets, thresholds, and historical Actions evidence. The revised order is Reviewer with Architect opinion, independent Tester, local CI, QA evidence assessment, PO acceptance, then PR. Replace active hosted references in delivery documents. Prevent legacy workflows from running during cutover.

Cutover decision: remove the three tracked workflow definitions. After local acceptance and before PR creation, disable precisely the legacy Server, Client and Documentation CI records and verify none is running. Legacy `gh-pages` publication is separate from product delivery and is outside this cutover. Bind evidence to the full candidate and fetched base SHA; if either changes, refresh and revalidate.

For this change, the locked documentation install, moderate dependency audit, fixture suite and checker are mandatory. Server/client application builds and tests are not applicable to this candidate if the final diff changes only documentation, Git ignore policy and hosted workflow definitions, and introduces no executable replacement. Future application changes still require the applicable local server/client gates. The local CI executor produces one set of gate results. Tester verifies behavior independently and QA assesses the recorded results.

The [Architect's planning opinion](architecture-opinion.md) recommends a compatible migration without a product ADR. Keep `PLAN.md`, `TASKS.md` and the original GE heading fragments canonical. Put one compact main entry under each stable heading; move lengthy legacy evidence to a linked archive if needed. Give open work linked `plan.md`, `tasks.md` and `teslim-kaydi.md` files. Reconcile GE-207 from GitHub without rewriting its historical local evidence.

Start product planning with GE-204, GE-303 and GE-306. GE-306 owns the shared service-operation contract before GE-307 integrates with it. Serialize shared file edits and merges. Require GE-204 and GE-209 evidence as part of final GE-401 acceptance without rewriting issue-declared dependencies. GE-402 and GE-403 can follow GE-401 in parallel; GE-404 follows all three.

Planning sources: [Task ledger](../../TASKS.md), [Workflow](../../WORKFLOW.md), [quality profile](../../quality-profile.md). Preserve issue-first delivery and established gates.

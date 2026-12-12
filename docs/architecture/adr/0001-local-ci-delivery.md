# ADR 0001: Local CI and delivery evidence

**Status:** Accepted on 2026-12-12\
**Scope:** Delivery policy\
**References:** [Delivery ledger migration, K5](../../chore/delivery-ledger/plan.md), [workflow](../../WORKFLOW.md), [quality profile](../../quality-profile.md)

## Context

The former policy required GitHub Actions checks on pull requests. The product owner approved moving the applicable checks and builds before pull request creation. The migration must retain the existing check coverage, thresholds, and target requirements, and preserve prior Actions results as historical evidence.

## Decision

Review and Architect opinion precede independent Tester clearance. Tester verifies acceptance behavior and records which criteria await automated evidence. A separate local CI executor runs the applicable automated gates and builds once for the cleared candidate. Tester uses those results for the criteria awaiting automation, and QA assesses the same evidence. Neither Tester nor QA repeats the local CI suites. Failed or missing mandatory checks block PO acceptance and PR creation. The [workflow](../../WORKFLOW.md) defines applicable commands and environments.

Bind the evidence to the full candidate commit SHA and the full current target-branch base SHA integrated into the candidate. Run from a clean checkout and record the Tester clearance time, executor, tool and platform versions, commands, exit status, and durable log and artifact references as applicable. Keep the evidence accessible without changing the candidate commit. Confirm the PR head and base match the accepted pair before merge. If either changes, validate the new candidate and record fresh acceptance before proceeding.

For [issue #99](https://github.com/yildizib/go-car-auto-service/issues/99), remove the Client CI, Server CI, and Documentation CI definitions in the cutover candidate. After local acceptance and before opening the PR, disable those three GitHub workflows and confirm that none has a queued or in-progress run. Keep the separate Pages publication configuration and historical Actions evidence intact.

## Consequences

The PR records and exposes a locally accepted change for merge. The executor must have the environments needed for the applicable checks; a missing required platform leaves the gate open. GitHub Actions run links from earlier deliveries remain valid evidence for those earlier candidates. Product component boundaries and runtime behavior are unchanged.

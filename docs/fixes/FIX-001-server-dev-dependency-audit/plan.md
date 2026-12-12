# FIX-001 — Restore the server development dependency audit gate

Tracking: [#101](https://github.com/yildizib/go-car-auto-service/issues/101). Baseline `73fc35b7c2401bb67950eabca975453ee3105f0b`. Delivery phase 4. Developers and the local CI executor need the full server dependency audit to pass without weakening it. GE-204, GE-303 and GE-306 are blocked. See the [main task index](../../TASKS.md#epic-4--integration-operations-and-pilot-readiness), [workflow](../../WORKFLOW.md) and [quality profile](../../quality-profile.md).

## Reproduction and boundary

From `server/` on the baseline with Node 22.19.0, run the locked install and full `npm audit`. Prior same-lockfile runs found 21 entries (one critical, 19 moderate and one low, including propagated findings). The production-only audit found zero; it cannot replace the full gate. Application behavior, runtime dependencies, release plans and audit thresholds stay unchanged.

| Criterion | Expected outcome | Evidence |
| --- | --- | --- |
| K1 | Only affected development dependency paths and narrowly required test configuration change. The lockfile resolves patched versions; the production dependency graph is unchanged. | Reviewer and independent Tester compare the actual graph and candidate/base before local CI. |
| K2 | ESLint and representative TypeScript unit and PostgreSQL integration tests work, with no loss of suite discovery or change to coverage scope. | Tester verifies discovery, config and representative behavior before local CI. |
| K3 | Pinned locked install, full `npm audit`, applicable full server gates, named foundation-security integration, production build and Docker build all pass. | Separate local CI execution on the approved SHA and base; Tester interprets and QA assesses the same evidence. |

## Architecture decision

Use compatible lockfile updates for `cross-spawn` and `minimatch`. Prefer upstream-compatible resolution for the Jest coverage chain. If no upstream graph resolves the affected dependency, evaluate the narrow Jest 30/compatible `ts-jest` approach with exact parent-scoped overrides. Validate every resulting path and test-runner behavior. Do not downgrade to an unrelated major version, force a global override, narrow the audit to production, or mask failing suites. If no bounded, compatible fix can be demonstrated, leave the gate failing and report the evidence. No product architecture or delivery-policy ADR changes.

The PO approved a further exact override of `minimatch` to `11.0.12` only beneath `test-exclude@7.0.1`, alongside that parent's scoped `glob` override. Current upstream `minimatch` 9/10 and supported `test-exclude` refreshes do not clear the advisory union. The candidate must demonstrate include/exclude behavior and preserve coverage and test discovery.

The Architect verified that no published supported upstream `test-exclude` refresh clears the remaining `minimatch` advisory ranges. Use an exact `minimatch` 11.0.12 pin only under `test-exclude@7.0.1`, already used as a scope for the patched `glob` path. Retain Babel coverage; switching providers would not remove the installed advisory path and would change measurement. The override crosses the parent's declared range, so verify representative include/exclude behavior, the lockfile and discovery parity before accepting it.

# GE-307 — delivery record

[Issue #32](https://github.com/yildizib/go-car-auto-service/issues/32) | [Plan](plan.md) | [Tasks](tasks.md) | [Historical ledger](../../TASKS-HISTORY.md#ge-307--deliver-free-operations-and-open-visit-updates)

Accepted and merged by [PR #115](https://github.com/yildizib/go-car-auto-service/pull/115) at `4463f010dce929325acafb2966f6d235c2702950`. The [issue evidence thread](https://github.com/yildizib/go-car-auto-service/issues/32) records the fixed candidate, integrated base, local commands, results, verification limits and acceptance.

## Contract to verify

- Reuse the visit operations collection and detail endpoints. Creating a free operation sends `kind: "free"`, `title` and `note`; editing sends the current `version`, `title` and `note`. Maintenance clients continue to select a published `revisionId`.
- Trim both fields and reject blank values, embedded NULs, titles over 120 Unicode code points and notes over 5,000. A free operation has no template revision or checklist items. Confirm its title, note, actual actor and server timestamp on read, then verify the operation appears in the permission-filtered visit timeline.
- Verify create and update permissions independently of checklist permissions, location assignment, closed-visit rejection and stale-version conflicts. Image-only content and parts belong to GE-308.
- If a save response is lost, do not resubmit the draft. After an uncertain create, refresh the visit's operation list and inspect the saved record before starting another. After an uncertain edit, reload the operation before editing again.

Before PR: record full head and fetched base SHAs, independent Reviewer and Tester evidence, applicable local CI executor commands/results, QA evidence assessment and PO acceptance. Failed or missing applicable gates block the PR; revalidate if head or base changes. See [Workflow](../../WORKFLOW.md).

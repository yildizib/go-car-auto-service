# Project quality profile

Updated 2026-12-12. Scope: `yildizib/go-car-auto-service`. [Architect planning verification](chore/delivery-ledger/architecture-opinion.md). The authoritative local commands and existing coverage thresholds are in [Workflow](WORKFLOW.md) and [Server development](DEVELOPMENT.md).

| Gate | Environment and evidence |
| --- | --- |
| Documentation | Node 22.19.0 locked install, moderate dependency audit, checker fixture suite and link, diagram and planning checks, recorded locally. |
| Server | From `server/`: run the [local checks](WORKFLOW.md#reproducible-local-checks) with Node.js 22.19.0, disposable PostgreSQL 16.10 and Docker. Record format, lint, unit tests, production and container builds, HTTP/OpenAPI and PostgreSQL security regressions, including the named full-chain suite result from the full integration run. Existing domain/use-case gate: 80% line and 70% branch coverage, excluding generated code. |
| Client | Flutter 3.50.1 lockfiles, format, analysis of both packages, tests, boundaries, Android APK and Android smoke tests for mobile workflow changes. Only Android is active. All desktop and Apple client targets are deferred. Physical-device checks require device evidence. |
| Delivery | Record full head and fetched base SHAs, environment, commands, results and evidence. Reviewer with Architect opinion → independent Tester → separate local CI executor → QA evidence review → PO acceptance → PR. Failed or missing applicable mandatory checks block the PR; refresh evidence if head or base changes. |
| Release | Apply [Workflow](WORKFLOW.md) and the pilot criteria in [Tasks](TASKS.md); record physical-device, deployment and restore evidence where applicable. |

No additional project thresholds are introduced. Where the role-level 80% gate applies, measure changed executable production lines on the fixed candidate against the recorded base. Report the unrounded result and numerator/denominator. Document the mapping to the coverage report; there is no repo-wide diff coverage command. Markdown-only changes have no executable denominator.

## Tools

- OpenCode, repository root, 2026-12-12: Context Mode and RTK executed against the project; RTK recorded project-scoped measurements. `ccusage opencode daily --offline` completed.
- Serena activated the repository root; no language server was active in the activation response. Use scoped repository search if symbol tooling is unavailable.
- Beads: verified the root `.beads/` workspace after local initialization with no hooks or agent file edits. Origin SSH authentication failed during Dolt discovery; the local database is usable.
- Basic Memory: `main`, `Projects/go-car-auto-service/`.
- Root ignore rules verified with `git check-ignore --no-index`; no local tool paths were tracked. Local client settings, skills, caches and state (including `.opencode/`, `.agents/`, `.rtk/` and `.rk/`) stay out of commits. Repeat ignore and staged-path checks for new worktrees.

## Historical model decisions

Under the product owner's single-agent instruction, the active agent performs the roles sequentially without delegation or a model change. See [Quality gates](WORKFLOW.md#quality-gates).

Approved by the project owner on 2026-12-12 for OpenCode V2 and `yildizib/go-car-auto-service`. Both model/effort combinations were confirmed in the OpenCode catalog.

| Role | Model | Reasoning effort |
| --- | --- | --- |
| PO | `openai/gpt-6.2-sol` | medium |
| Architect | `openai/gpt-6.2-sol` | medium |
| Developer | `openai/gpt-6.1-terra` | low |
| Reviewer | `openai/gpt-6.1-terra` | low |
| Tester | `openai/gpt-6.1-terra` | low |
| QA | `openai/gpt-6.1-terra` | low |

Basic Memory decision: `Projects/go-car-auto-service/model-secimi.md`.

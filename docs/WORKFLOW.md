# Branching, quality, and releases

This is Go Electric's issue-based `develop`/`main` workflow for its Flutter clients and NestJS server. Describing the workflow does not itself authorize branches, commits, tags, or releases.

## Branches and reviews

- `main` is the released line. `develop` is the integration line. Protect both: changes arrive through reviewed PRs with required checks; no direct commits or force merges.
- Track each reviewable unit in an issue. Agent-created branches start from `develop` and use `codex/feature/<slug>-<issue>`, `codex/fix/<slug>-<issue>`, or `codex/chore/<slug>-<issue>`. Use one branch and PR for one cohesive issue; use multiple commits when useful.
- Create the issue first, write its English Markdown scope and acceptance checks, then create its branch using the assigned issue number. Run relevant local QA before an authorized commit and push. Open a PR only after local checks pass; recheck PR CI/builds and update the branch against newer `develop` before merge. Close the issue only after its merged result is verified on `develop`.
- Commit subjects use `#<issue>: <imperative summary>` after the user has authorized a commit. PRs for ordinary work target `develop`. The user owns review and merge decisions unless explicitly delegated for a specific run; release decisions remain with the user.
- Urgent production fixes branch from `main` as `codex/hotfix/<slug>-<issue>`, target `main`, and are then brought back into `develop`.
- Do not create a branch, commit, push, PR, merge, tag, deploy, or publish merely because this document describes the workflow. The user's explicit request controls those actions.

## Versioning and release paths

Server and installed clients use independent SemVer versions: `server/vX.Y.Z` and `client/vX.Y.Z`. A client version applies to Android, desktop, and later iOS; platform-specific build numbers differ. During the pilot, `0.x` versions communicate that the product is still evolving.

```mermaid
flowchart LR
  A["Issue branch"] --> B["PR and CI to develop"]
  B --> C["release/server-vX.Y.Z or release/client-vX.Y.Z"]
  C --> D["Release QA and PR to main"]
  D --> E["User review and merge"]
  E --> F["Tag server/vX.Y.Z or client/vX.Y.Z"]
  F --> G["Build and distribute component"]
  E --> H["Sync main back into develop"]
```

- A release branch starts from `develop`. Its PR targets `main`. After the user approves and merges it, tag the merged `main` commit and sync `main` back to `develop`; then remove the temporary release branch.
- A server release builds a versioned container image, checks migration compatibility, deploys, verifies health and key tenant workflows, and records a rollback path. Database changes must remain compatible with already installed clients during rollout.
- A client release builds and validates the private Android APK and supported desktop packages. Add registered-device iOS distribution when the iOS pilot begins. Signing credentials stay outside the repository.
- `/api/v1` remains compatible with the current and previous deployed client minor versions during staggered updates. Breaking changes require an explicit transition and version plan.
- Tag-driven release automation may build artifacts, but publishing or production deployment remains a user decision. Never bypass failed checks to merge or release.

## Quality gates

Before requesting review, run checks relevant to the change:

| Area | Required evidence |
| --- | --- |
| Flutter | Formatting check, static analysis, unit/widget tests, and a build for each affected target; architecture check that UI imports only UI services and does not access services/facades directly; Android device smoke test for mobile workflow changes |
| NestJS | Formatting/lint, unit tests with a recorded coverage report (at least 80% line and 70% branch coverage for domain/use-case code, excluding generated code), HTTP API contract/integration tests for every changed endpoint, PostgreSQL integration tests including RLS and migrations, production build, and container build; verify domain/use-case boundaries against HTTP and TypeORM adapters |
| Data/security | Two-tenant isolation, location boundaries, same-location appointment conversion and wrong-location direct intake, permission changes, last-admin protection, database-generated `bigint` IDs across instances, lossless decimal-string ID serialization, single append-only audit coverage and rollback, timeline projection and redaction, actor/time metadata, eligible-record soft deletion and restore conflicts, published-revision immutability, concurrency, server-clock UTC automatic timestamps, offset-bearing appointment input converted to UTC, UTC API output, device-local display, and wrong-device-clock handling |
| Infrastructure | One-command Docker Compose local startup and health check, versioned VPS container/Compose configuration under `infra/`, container configuration validation, non-root runtime check, private shared-media mount verification, backup and restore test when storage or database operations change |
| Documentation | Markdown links, Mermaid syntax, terminology, and agreement among plan, flows, ERD, and release rules |

CI should run the relevant gates on PRs to `develop` and `main`. Exact command names and pinned tool versions belong here once project manifests and CI exist; use only commands applicable to this repository.

GE-003–GE-007 build the foundational schema before RLS and audit triggers exist. Their PRs must test physical tenant references and lifecycle constraints. GE-008 and GE-010 apply RLS and audit coverage to every foundation table before GE-012 allows domain-write PRs. Later table migrations include their applicable policies, audit coverage, and indexes in the same PR.

# Branching, quality, and releases

This is Go Electric's issue-based `develop`/`main` workflow for its Flutter clients and NestJS server. Describing the workflow does not itself authorize branches, commits, tags, or releases.

## Branches and reviews

- `main` is the released line. `develop` is the integration line. Changes arrive through reviewed PRs; no direct commits or force merges. Configure branch protection and required checks when available. The current private-repository plan denied the branch-protection API request, so enforcement is not verified: until it is available, the integration manager must manually confirm every required check is green for the exact PR head and current base before merging.
- Track each reviewable unit in an issue. Agent-created branches start from `develop` and use `codex/feature/<slug>-<issue>`, `codex/fix/<slug>-<issue>`, or `codex/chore/<slug>-<issue>`. Use one branch and PR for one cohesive issue; use multiple commits when useful.
- Create the issue first, write its English Markdown scope and acceptance checks, then create its branch using the assigned issue number. Run relevant local QA before an authorized commit and push. Open a PR only after local checks pass; recheck PR CI/builds and update the branch against newer `develop` before merge. Successful required PR checks on the exact head and current base are the CI delivery gate. After confirming the PR merged into `develop`, close the issue and advance dependent work without waiting for another `develop` CI/build run.
- After confirming the issue is closed and its PR is merged, delete the issue branch locally and remotely. Verify that its head matches the reviewed PR and preserve any uncommitted work or unmerged commits.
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
| Data/security | Two-tenant isolation, location boundaries, same-location appointment conversion and wrong-location direct intake, permission changes, last-admin protection, database-generated `bigint` IDs across instances, lossless decimal-string ID serialization, single append-only audit coverage and rollback, globally scoped verified staff sign-in before tenant selection without tenant timeline leakage, timeline projection and redaction, actor/time metadata, eligible-record soft deletion and restore conflicts, published-revision immutability, concurrency, server-clock UTC automatic timestamps, offset-bearing appointment input converted to UTC, UTC API output, device-local display, and wrong-device-clock handling |
| Infrastructure | One-command Docker Compose local startup and health check, versioned VPS container/Compose configuration under `infra/`, container configuration validation, non-root runtime check, private shared-media mount verification, backup and restore test when storage or database operations change |
| Documentation | Markdown links, Mermaid syntax, terminology, and agreement among plan, flows, ERD, and release rules |

CI runs server and client gates on PRs targeting `develop` or `main` and on pushes to those branches. Per the user's delivery decision of 2026-11-29, successful required PR checks suffice; post-merge `develop` runs provide supplementary evidence and are not a waiting gate for issue closure or dependent work. Investigate any reported failure, but do not wait for duplicate builds to complete. Each changed API endpoint needs HTTP tests for success and applicable validation, authentication, authorization, tenant/location isolation, optimistic conflict, and OpenAPI conformance. Unimplemented endpoints are not counted as tested.

## Reproducible local checks

Run these commands from the indicated directory. Use Node.js 22.19.0, Flutter 3.50.1 and a compatible Docker Compose CLI (`docker compose` or standalone `docker-compose`). Set `TEST_DATABASE_URL` to an explicitly disposable PostgreSQL database: the integration suites create isolated schemas and login roles, so its test account needs schema-creation and role-creation privileges. Do not use a production database. An absent database URL is a failure, not a skipped security gate.

From `server/`:

```sh
npm ci
npm run format:check
npm run lint
npm test
npm run build
npm run test:integration
npm audit
docker build --tag go-electric-server:qa .
```

Every server PR must run architecture boundary checks and update [the SQL exception register](SQL-EXCEPTIONS.md) for each native SQL use, its PostgreSQL-specific need, and why TypeORM cannot safely express it; report none when no exceptions apply. All server development must use entities and transaction-bound repositories or QueryBuilder for ordinary access. A role-scoped QueryRunner sets tenant context once inside the transaction and passes the same EntityManager to all tenant queries; global managers and repositories are forbidden for tenant work. PostgreSQL RLS remains authoritative. Document minimal parameterized native SQL exceptions for PostgreSQL-specific transaction context, security, locking, migrations, or operations that cannot safely use TypeORM. Test non-owner role privileges, two-tenant isolation, concurrent requests, rollback, and pooled connection context cleanup, including failures and direct repository access. Verify cleanup or eviction of connections poisoned by session-level settings after success and failure; fail closed if cleanup cannot be proven, without relying on private TypeORM driver internals. GE-013–GE-015 completed the runtime conversion; future application adapters must preserve these boundaries.

The integration command includes the full-chain `test/foundation-security.integration.ts` test and historical migration upgrade tests; both are required evidence, because historical suites intentionally stop at their target migration. To run that suite alone after building, use `npx jest --runInBand --config jest.integration.config.cjs --runTestsByPath test/foundation-security.integration.ts`. Record the PostgreSQL version and result; migration, RLS, permissions, audit and rollback checks must pass together before domain-write PRs merge.

From `client/`:

```sh
flutter pub get --enforce-lockfile
dart format --output=none --set-exit-if-changed lib test platform/lib
flutter analyze --no-pub
flutter test --no-pub
python3 tool/check_boundaries.py
python3 tool/test_boundaries.py
flutter build apk --debug --no-pub
flutter build macos --debug --no-pub
```

From `client/platform/`, run `flutter pub get --enforce-lockfile`, `flutter analyze --no-pub`, and `flutter build macos --debug --no-pub` on a supported macOS host. Run other affected target builds and Android device smoke tests on suitable hosts; record any that cannot be run. CI currently builds Android and both macOS packages; Linux, Windows, iOS, and physical-device coverage are not implied.

From the repository root, run the documentation checks with the lockfile-pinned Mermaid parser:

```sh
mkdir -p .local-sdk/npm-cache .local-sdk/tmp
npm_config_cache="$PWD/.local-sdk/npm-cache" TMPDIR="$PWD/.local-sdk/tmp" npm ci --prefix tools/docs-package --ignore-scripts
python3 tools/test_check_docs.py
python3 tools/check_docs.py
```

These checks validate local Markdown links, Mermaid syntax and selected cross-document consistency rules; they do not fetch external links or prove all product decisions consistent.

## Three-lane integration

At the start of an integration batch, the manager records the exact merged `develop` commit and assigns each issue, worktree, dependencies and non-overlapping file ownership. The GE-012 baseline is `4d1a701`. The server/data lane owns server domain, migrations and backend tests; the client lane owns Flutter code, runner files and client tests; the integration lane owns CI, cross-cutting fixtures and shared documentation. Assign any shared file to one lane explicitly before editing it, including `PLAN.md`, `ERD.md`, `FLOWS.md`, `WORKFLOW.md`, `TASKS.md`, common migrations and CI workflows. The migration integration owner reserves names and orders migrations across lanes.

Each lane reports its base SHA, changed files, local QA, unresolved dependencies and PR checks. Merge only one compatible PR at a time after review and green checks for its current head and base; refresh and retest dependent branches against the newly merged `develop` before the next merge. Record the PR checks and confirmed merge commit in the task ledger and issue; do not wait for merged-commit CI. For delegated implementation, the manager personally reviews changes and runs independent local QA before commit or push. The manager confirms manual review and check status where branch protection is unavailable; release, `main` merge and deployment remain separately controlled decisions.

GE-003–GE-007 build the foundational schema before RLS and audit triggers exist. Their PRs must test physical tenant references and lifecycle constraints. GE-008 and GE-010 apply RLS and audit coverage to every foundation table before GE-012 allows domain-write PRs. Later table migrations include their applicable policies, audit coverage, and indexes in the same PR.

Platform authentication changes require the PostgreSQL privilege, audit redaction, session replay and concurrency tests, HTTP contract checks, and client session lifecycle tests described in [platform authentication](PLATFORM-AUTH.md). Support-read changes also require tests for the separate support-only role, denial of direct table access and other roles' function execution, platform-session binding, post-lock database-clock expiry and concurrent session ending, application-server UTC audit times within ±300 seconds of the post-lock database clock, and no result exposed before the audit transaction commits. Include audit failure, rollback, redaction and role-provisioning upgrade checks.

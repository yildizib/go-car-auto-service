# Branching, quality, and releases

This is Go Electric's issue-based `develop`/`main` workflow for its Flutter clients and NestJS server. Describing the workflow does not itself authorize branches, commits, tags, or releases.

## Branches and reviews

- `main` is the released line; `develop` is the integration line. Changes arrive through reviewed PRs; no direct commits or force merges. The integration manager manually verifies local delivery evidence for the exact candidate head and fetched current base before PR creation and merge; branch protection enforcement is not verified.
- Track each reviewable unit in an issue. Agent-created branches start from `develop` and use `codex/feature/<slug>-<issue>`, `codex/fix/<slug>-<issue>`, or `codex/chore/<slug>-<issue>`. Use one branch and PR for one cohesive issue; use multiple commits when useful.
- Create the issue first, write its English scope and acceptance checks, then create its branch. After author checks and a fixed candidate, proceed through Reviewer with Architect opinion, independent Tester behavioral verification, a separate local CI executor’s applicable automated gates, QA evidence review without rerunning the suite, and PO acceptance. Record full candidate head and fetched base SHAs, environment, commands, results and evidence before opening a PR. A failed or missing applicable mandatory gate blocks the PR. If head or base changes, refresh and revalidate affected evidence before PR or merge. After confirming the PR merged into `develop`, close the issue and advance dependent work.
- After confirming the issue is closed and its PR is merged, delete the issue branch locally and remotely. Verify that its head matches the reviewed PR and preserve any uncommitted work or unmerged commits.
- Commit subjects use `#<issue>: <imperative summary>` after the user has authorized a commit. PRs for ordinary work target `develop`. The user owns review and merge decisions unless explicitly delegated for a specific run; release decisions remain with the user.
- Urgent production fixes branch from `main` as `codex/hotfix/<slug>-<issue>`, target `main`, and are then brought back into `develop`.
- Do not create a branch, commit, push, PR, merge, tag, deploy, or publish merely because this document describes the workflow. The user's explicit request controls those actions.

## Versioning and release paths

Server and installed clients use independent SemVer versions: `server/vX.Y.Z` and `client/vX.Y.Z`. A client version applies to Android, desktop, and later iOS; platform-specific build numbers differ. During the pilot, `0.x` versions communicate that the product is still evolving.

```mermaid
flowchart LR
  A["Issue branch"] --> B["Local gates and PR to develop"]
  B --> C["release/server-vX.Y.Z or release/client-vX.Y.Z"]
  C --> D["Release QA and PR to main"]
  D --> E["User review and merge"]
  E --> F["Tag server/vX.Y.Z or client/vX.Y.Z"]
  F --> G["Build and distribute component"]
  E --> H["Sync main back into develop"]
```

- A release branch starts from `develop`. Its PR targets `main`. After the user approves and merges it, tag the merged `main` commit and sync `main` back to `develop`; then remove the temporary release branch.
- A server release builds a versioned container image, checks migration compatibility, deploys, verifies health and key tenant workflows, and records a rollback path. Database changes must remain compatible with already installed clients during rollout.
- Android is the only active client target. Build and validate the private Android APK. Defer Windows, Linux, macOS, iOS and iPadOS client work until explicitly resumed. Signing credentials stay outside the repository.
- `/api/v1` remains compatible with the current and previous deployed client minor versions during staggered updates. Breaking changes require an explicit transition and version plan.
- Build and validate release artifacts locally; publishing or production deployment remains a user decision. Never bypass failed checks to merge or release.

## Quality gates

When the product owner directs single-agent delivery, perform author verification, review and architecture assessment, behavioral testing, clean-checkout CI, and evidence review as sequential passes. Record the single executor and each pass separately. In this mode the separate passes satisfy the workflow's reviewer, Tester and CI role requirements; they are not independent personnel approvals. The product owner retains acceptance authority and may delegate delivery against the recorded evidence.

Before requesting review, run checks relevant to the change:

| Area | Required evidence |
| --- | --- |
| Flutter | Formatting check, static analysis, unit/widget tests, and a build for each affected active target; architecture check that UI imports only UI services and does not access services/facades directly; Android device smoke test for mobile workflow changes |
| NestJS | Formatting/lint, unit tests with a recorded coverage report (at least 80% line and 70% branch coverage for domain/use-case code, excluding generated code), HTTP API contract/integration tests for every changed endpoint, PostgreSQL integration tests including RLS and migrations, production build, and container build; verify domain/use-case boundaries against HTTP and TypeORM adapters |
| Data/security | Two-tenant isolation, location boundaries, same-location appointment conversion and wrong-location direct intake, permission changes, last-admin protection, database-generated `bigint` IDs across instances, lossless decimal-string ID serialization, single append-only audit coverage and rollback, globally scoped verified staff sign-in before tenant selection without tenant timeline leakage, timeline projection and redaction, actor/time metadata, eligible-record soft deletion and restore conflicts, published-revision immutability, concurrency, server-clock UTC automatic timestamps, offset-bearing appointment input converted to UTC, UTC API output, device-local display, and wrong-device-clock handling |
| Infrastructure | One-command Docker Compose local startup and health check, versioned VPS container/Compose configuration under `infra/`, container configuration validation, non-root runtime check, private shared-media mount verification, backup and restore test when storage or database operations change |
| Documentation | Markdown links, Mermaid syntax, terminology, and agreement among plan, flows, ERD, and release rules |

Applicable gates run locally from a clean checkout of the fixed candidate after independent Tester clearance and before PR creation. The local CI executor records Tester clearance time, executor, tool and platform versions, commands, exit status and durable logs and artifacts once; Tester interprets the results for criteria awaiting automation and QA assesses the same evidence without rerunning the suite. Bind evidence to the full candidate and integrated fetched target-base SHAs; if either changes, validate the new candidate and record fresh acceptance. Historical hosted results remain historical evidence, not active gates. Each changed API endpoint needs HTTP tests for success and applicable validation, authentication, authorization, tenant/location isolation, optimistic conflict, and OpenAPI conformance. Unimplemented endpoints are not counted as tested.

For the cutover, after acceptance and immediately before opening the public PR, disable only the legacy Server, Client and Documentation CI workflow records and verify none is running. Do not disable or alter Pages. Remote actions require user authorization.

## Reproducible local checks

Run these commands from the indicated directory. Use Node.js 22.19.0, Flutter 3.50.1, Java 17 for Android, PostgreSQL 16.10 and a compatible Docker Compose CLI (`docker compose` or standalone `docker-compose`). Set `TEST_DATABASE_URL` to an explicitly disposable PostgreSQL database: the integration suites create isolated schemas and login roles, so its test account needs schema-creation and role-creation privileges. Do not use a production database. An absent database URL is a failure, not a skipped security gate. Record versions, full head and fetched base SHAs, command output and results; explain any non-applicable gate.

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

The full integration command includes the full-chain `test/foundation-security.integration.ts` test and historical migration upgrade tests; both are required evidence, because historical suites intentionally stop at their target migration. Record the named full-chain suite result from that run, without rerunning it as a duplicate gate. Record the PostgreSQL version and result; migration, RLS, permissions, audit and rollback checks must pass together before domain-write PRs merge.

From `client/`:

```sh
flutter pub get --enforce-lockfile
dart format --output=none --set-exit-if-changed lib test platform/lib
flutter analyze --no-pub
flutter test --no-pub
python3 tool/check_boundaries.py
python3 tool/test_boundaries.py
flutter build apk --debug --no-pub
```

From `client/platform/`, run `flutter pub get --enforce-lockfile` and `flutter analyze --no-pub` as shared source checks. For mobile workflow changes, run an Android smoke test and identify the emulator or physical device and any simulated services. Only Android builds and device checks apply to current client PRs and releases. Record other targets as deferred. Keep server, data and security gates in force.

From the repository root, run the documentation checks with the lockfile-pinned Mermaid parser:

```sh
mkdir -p .local-sdk/npm-cache .local-sdk/tmp
npm_config_cache="$PWD/.local-sdk/npm-cache" TMPDIR="$PWD/.local-sdk/tmp" npm ci --prefix tools/docs-package --ignore-scripts
npm_config_cache="$PWD/.local-sdk/npm-cache" TMPDIR="$PWD/.local-sdk/tmp" npm audit --prefix tools/docs-package --audit-level=moderate
python3 tools/test_check_docs.py
python3 tools/check_docs.py
```

These checks validate local Markdown links, Mermaid syntax and selected cross-document consistency rules; they do not fetch external links or prove all product decisions consistent.

## Three-lane integration

Use the [active execution order](TASKS.md#active-execution-order) to select ready work. Parallel feature tracks do not grant overlapping ownership. Record PO acceptance against the reviewed head and base before PR creation; after merge, reconcile the PR, merge SHA and issue state in the feature delivery record and task index before scheduling dependent work. Preserve historical evidence when the next candidate changes.

At the start of an integration batch, the manager records the exact merged `develop` commit and assigns each issue, worktree, dependencies and non-overlapping file ownership. The GE-012 baseline is `4d1a701`. The server/data lane owns server domain, migrations and backend tests; the client lane owns Flutter code, runner files and client tests; the integration lane owns local gate coordination, cross-cutting fixtures and shared documentation. Assign any shared file to one lane explicitly before editing it, including `PLAN.md`, `ERD.md`, `FLOWS.md`, `WORKFLOW.md`, `TASKS.md` and common migrations. The migration integration owner reserves names and orders migrations across lanes.

Each lane reports its base SHA, changed files, local QA and unresolved dependencies. Merge only one compatible PR at a time after the prescribed reviews and applicable local gates for its current head and base; refresh and revalidate dependent branches against newly merged `develop` before the next merge. Record local evidence and confirmed merge commit in the task ledger and issue. The manager confirms manual review and gate status; release, `main` merge and deployment remain separately controlled decisions.

GE-003–GE-007 build the foundational schema before RLS and audit triggers exist. Their PRs must test physical tenant references and lifecycle constraints. GE-008 and GE-010 apply RLS and audit coverage to every foundation table before GE-012 allows domain-write PRs. Later table migrations include their applicable policies, audit coverage, and indexes in the same PR.

Platform authentication changes require the PostgreSQL privilege, audit redaction, session replay and concurrency tests, HTTP contract checks, and client session lifecycle tests described in [platform authentication](PLATFORM-AUTH.md). Support-read changes also require tests for the separate support-only role, denial of direct table access and other roles' function execution, platform-session binding, post-lock database-clock expiry and concurrent session ending, application-server UTC audit times within ±300 seconds of the post-lock database clock, and no result exposed before the audit transaction commits. Include audit failure, rollback, redaction and role-provisioning upgrade checks.

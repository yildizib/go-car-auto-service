# Go Electric V1 delivery tasks

Status: implementation in progress. The repository has a server and Flutter client foundation, database schema, tenant RLS, and an HTML prototype. Product flows remain incomplete. This file is the progress ledger for implementation; only checked subtasks and Closed issues have passed their recorded gates.

The accepted product and delivery decisions live in [PLAN.md](PLAN.md), [FLOWS.md](FLOWS.md), [ERD.md](ERD.md), and [WORKFLOW.md](WORKFLOW.md). The [HTML prototype](../tools/go-electric-prototype/README.md) is a screen and state reference only. If a task exposes a decision conflict, reconcile the affected normative documents in the same review before implementing a new rule. V1 exclusions in the plan are not backlog items here.

The repository structure is `server/` for NestJS modules (domain, use cases/ports, HTTP and TypeORM adapters), `client/` for the Flutter source tree (`lib/core`, `lib/facade`, `lib/service`, `lib/ui_service`, `lib/ui` and separate service/platform entry points), `infra/` for local and VPS Docker configuration, `docs/` for detailed decisions and progress, and `tools/` for the design prototype. Foundation directories exist; individual product capabilities are tracked below. Dependencies point inward: UI calls only UI service; UI service calls service; service uses facade; facade uses core. Server domain/use-case code does not import NestJS HTTP or TypeORM adapters.

## Tracking and delivery rules

- An epic groups work; each numbered task is one child GitHub issue, one cohesive issue branch, and one PR. The indented checkboxes are acceptance subtasks inside that issue, not separate branches. Keep the stable `GE-###` ID in the issue title and branch slug. Record the resulting issue, branch, PR, QA evidence, and blocker in the task's `Tracking` line. Do not mark a task complete until required PR checks pass on the exact head and current base, its PR is confirmed merged into `develop`, and the issue is closed; post-merge `develop` CI is supplementary, not a waiting gate. Do not infer completion from the HTML prototype.
- Open child issues with English Markdown descriptions. Each issue must contain context and links to normative documents; scope and exclusions; dependencies; the subtasks and observable acceptance criteria below; local validation and evidence; and delivery links. Use `gh` CLI to create them after this backlog passes local documentation QA. Parent epics need no separate implementation branch or PR.
- Follow [WORKFLOW.md](WORKFLOW.md): create the issue first, then branch from the current `develop` as `codex/feature/<slug>-<issue>` (or the applicable fix/chore prefix), one branch and PR per issue, commit subject `#<issue>: <imperative summary>`, and PR into `develop`. The task owner performs local QA before the manager approves commit/push/PR. The manager reviews the diff and tests, checks PR CI/builds, then may merge `develop` PRs and close their issues under the user's authorization for this run. Never bypass failing checks. Release branches, tags, deployment, and publication are outside this run.
- Three agents may work at once only on ready issues with disjoint ownership. They start from the same merged `develop` baseline. Merge ready PRs in dependency order, one at a time; after each merge, rebase or update remaining branches on the new `develop` and rerun relevant checks. Shared manifests, root module registration, permission seed, migration ordering, CI configuration, and common API contracts have one integration owner at a time. Do not merge a domain write path before its tenant authorization, RLS, and audit coverage are verified.
- Track each task as `Planned`, `Ready`, `In progress`, `Local QA passed`, `PR/CI`, `Merged`, `Closed`, or `Blocked: <reason>`. The checkbox and `Tracking` line are the source of progress truth. Record test commands/results and PR links there when they exist. A blocked or unverified check stays visible; `Merged` and `Closed` are distinct stages.
- For every API subtask, publish the `/api/v1` OpenAPI operation with its HTTP method and route, request and response schema, decimal-string IDs, UTC timestamps, authorization and location rule, validation errors, `409` version conflict where applicable, and forbidden/not-found behavior. The resource/action inventory below is required work, not a frozen route spelling or wire schema.
- Every future server task must use TypeORM entities and transaction-bound repositories or QueryBuilder for ordinary data access. Every tenant query uses the same role-scoped QueryRunner transaction and EntityManager after context is set once; global managers/repositories are forbidden. PostgreSQL RLS remains mandatory. Each server PR runs architecture and relevant isolation, concurrency, rollback and pooled-context tests and updates the minimal parameterized SQL exception register in [SQL-EXCEPTIONS.md](SQL-EXCEPTIONS.md).
- For every tenant write, use the authenticated actor and server UTC clock, a transaction, optimistic version checks, composite tenant keys, RLS transaction context, and the single database audit mechanism. Reject client-supplied lifecycle actors/times. New table migrations must add applicable RLS, audit trigger, indexes, and rollback or forward-fix verification before the feature PR merges.

## Parallel work plan and merge gates

| Gate | Agent A | Agent B | Agent C | Merge condition |
| --- | --- | --- | --- | --- |
| Foundation | Shared foundation tasks GE-001–GE-022 are owned and merged in dependency order; other agents may review contracts or prepare isolated UI/test work | — | — | Schema migration order in ERD, tenant isolation, permission checks, and audit foundations pass before domain writes |
| Wave 1 | GE-101, then GE-013, parallel GE-014/GE-016/GE-017, parallel GE-018/GE-019/GE-020 and GE-021, GE-022, GE-015, and GE-102: staff identity, TypeORM transition, and active tenant/location | GE-105: separate platform identity and MFA | GE-302: private media storage port | Complete; GE-102 merged in PR #83. Each issue has its own branch, shared files have one integration owner, and merges are serial |
| Wave 2 | GE-103–GE-104, then GE-106–GE-107 when ready: tenant and platform administration | GE-201–GE-203: customers, vehicles, appointments | GE-301, then GE-304 when ready: templates and audit inspection | Complete: GE-103, GE-201, GE-301, GE-104, GE-202, GE-304, GE-106, GE-203 and GE-107 merged sequentially in PRs #85–#93 |
| Wave 3 | GE-108–GE-109: shared client language/accessibility and prototype parity | GE-205, then GE-206–GE-207 and GE-204 when ready; GE-210, then GE-208–GE-209 and GE-211 when work dependencies merge | GE-303, GE-306–GE-309, GE-305: timeline, operations, trash | GE-108 and GE-205 began in parallel from the Wave 2 baseline, refreshed to `f7a198b`. The manager owns shared integration, migration ordering, documentation and independent QA. Integrate visit/work dependencies serially; revalidate each PR after intervening merges |
| Final | GE-401–GE-404: full QA, operations, pilot, and backlog closure | Review/support | Review/support | All feature PRs merged and checks green before pilot readiness is marked complete |

Dependencies govern readiness even when a table places tasks in the same wave. A task may be prepared against agreed contracts, but it cannot be merged while a required issue is open. GE-201 and GE-301 require GE-102's authenticated tenant and active-location context before their public API/UI flows can be accepted; client-supplied tenant or actor IDs cannot substitute for it. Reserve migration names/order in GE-003 and keep the ERD sequence: identity and tenant; customer and vehicle; appointment, visit and handover; templates, work and media; audit; then policies, triggers and indexes. If parallel work needs a new shared migration or contract, assign one integration issue rather than editing it in competing branches.

## Epic 0 — Shared foundation

### GE-001 — Establish the repository and server architecture

**Dependencies:** none. **Flows:** all. **Tracking:** Closed; issue #1; branch `codex/feature/server-foundation-1`; PR #46 merged into `develop` (`89821ccb`); evidence: format, lint, 8 unit tests, 3 HTTP tests, build, npm audit 0, Docker build/Compose, two-instance database interruption and recovery, non-root runtime, clean-checkout unit tests, PR CI passed.

- [x] Create the server project structure as a TypeScript/NestJS clean-architecture modular monolith: domain/core, use cases, ports, HTTP adapters, and TypeORM persistence adapters; define module ownership for identity, customer/vehicle, appointment, visit, work, media, audit, and platform paths.
- [x] Create `infra/` with one-command local Docker Compose startup for the API and PostgreSQL, development configuration examples without secrets, health checks, migration execution, and stateless-instance conventions.
- [x] Add configuration validation, request correlation, centralized error mapping, health endpoints, and a versioned non-root API image suitable for the later VPS Compose deployment.
- [x] Document local startup, pinned tools, and production build commands; keep secrets and machine-specific paths outside tracked files.
- [x] Add the initial PR build gate for this server foundation: frozen dependency install, format/lint, unit coverage, HTTP API tests, full dependency audit, production build, and Docker image build. GE-012 expands the gate for later Flutter and data/security work.
- [x] Pass format/lint, unit-test harness, production build, and container build smoke checks. Acceptance: two server instances can start from the same configuration without in-process shared state.

### GE-002 — Establish the Flutter clients and screen architecture

**Dependencies:** GE-001. **Flows:** F1–F17. **Tracking:** Closed; issue #2; branch `codex/feature/flutter-foundation-2`; PR #52 merged into `develop` (`2463155`); evidence: Dart format, both Flutter analyses, nine widget tests, boundary checks including negative fixtures, hosted Android APK and both macOS builds, and server CI passed; iOS/Windows/Linux packages and device smoke remain unverified for later delivery issues.

- [x] Create one Flutter source tree with service app targets for Android, iOS, macOS, Windows, and Linux; define a separate platform desktop entry point and package identity.
- [x] Establish the inner-to-outer client layers `core -> facade -> service -> UI service -> UI`; UI widgets call UI services only and never import or call a service or facade directly. Add an architecture check for this boundary.
- [x] Define navigation, responsive step/panel layouts, loading/empty/error/forbidden states, active tenant/location header, API client boundary, and authenticated route handling. Guarded appointment and intake navigation are placeholders; product behavior remains future work.
- [x] Use the HTML prototype only for flow and state reference; add no local fake persistence as product behavior.
- [x] Pass formatting, analysis, widget-test harness, and build smoke checks for targets supported in the development environment; record untestable targets explicitly.

### GE-003 — Establish migration conventions and identity schema

**Dependencies:** GE-001. **Flows:** all. **Tracking:** Closed; issue #3; branch `codex/feature/identity-schema-3`; PR #47 merged into `develop` (`cc222df`); evidence: format, lint, 8 unit tests, build, npm audit 0, PostgreSQL migration/API integration 5 tests, Compose migration/repeat, 14 tables, ready 200, PR CI passed.

- [x] Establish versioned TypeORM migration naming and ordering, upgrade and rollback or forward-fix rules, and a single migration integration owner.
- [x] Migrate `ACTOR`, `TENANT`, `LOCATION`, `APP_USER`, `AUTH_SESSION`, `TENANT_MEMBERSHIP`, `MEMBERSHIP_LOCATION`, `TENANT_ROLE`, `MEMBERSHIP_ROLE`, `PERMISSION_DEFINITION`, `ROLE_PERMISSION`, `PLATFORM_ADMIN`, `PLATFORM_SESSION`, and `SUPPORT_SESSION`.
- [x] Use PostgreSQL-generated `bigint` identities/FKs, composite `(tenant_id,id)` references, creator/updater/deleter pairs, state checks, grant uniqueness, optimistic `version`, and the documented system-actor bootstrap exception.
- [x] Reserve a single migration naming/order owner for parallel issues; GE-004–GE-007 foundation tables receive tenant policies and audit coverage in GE-008/GE-010 before domain writes, while subsequent feature migrations include matching policies, audit coverage, and indexes in the same PR.
- [x] Test clean upgrade, grant/identity uniqueness, cross-tenant FK rejection, and rollback or documented forward-fix with at least two tenants and two locations.

### GE-004 — Migrate customer and vehicle records

**Dependencies:** GE-003. **Flows:** F3, F11. **Tracking:** Closed; issue #4; branch `codex/feature/customer-vehicle-schema-4`; PR #48 merged into `develop` (`4a342e6`); evidence: format, lint, 8 unit tests, build, npm audit 0, PostgreSQL migration/API integration 10 tests, Compose migration/repeat, 18 tables, ready 200, PR CI passed.

- [x] Migrate `CUSTOMER`, `CUSTOMER_CONTACT`, `VEHICLE`, and `VEHICLE_CUSTOMER` with tenant FKs, lifecycle pairs, status checks, version, and current-association constraints.
- [x] Add active VIN uniqueness, plate/name/phone search indexes, and history-safe references without enforcing plate uniqueness.
- [x] Test person/company constraints, one current primary customer, foreign plates, absent VIN, active VIN conflict, and two-tenant FK isolation.
- [x] Verify migration upgrade plus rollback or forward-fix before the PR can merge.

### GE-005 — Migrate appointments, visits, and handovers

**Dependencies:** GE-004. **Flows:** F2, F5, F6, F10. **Tracking:** Closed; issue #5; branch `codex/feature/visit-schema-5`; PR #49 merged into `develop` (`a127636`); evidence: format, lint, 8 unit tests, build, npm audit 0, PostgreSQL migration/API integration 12 tests, Compose migration/repeat, 21 tables, ready 200, PR CI passed.

- [x] Migrate `APPOINTMENT`, `SERVICE_VISIT`, and `VISIT_HANDOVER` with tenant/location/customer/vehicle references and server-owned lifecycle fields.
- [x] Add unique non-null appointment-to-visit and visit/kind handover constraints; preserve immutable visit location and `closed_at` rules.
- [x] Add appointment/visit filtering indexes and version/state checks, including transfer and conditional reason fields from the ERD.
- [x] Test duplicate conversion/handovers, cross-tenant links, closed/canceled states, and migration recovery.

### GE-006 — Migrate templates, service work, and media metadata

**Dependencies:** GE-005. **Flows:** F4, F7–F9, F13. **Tracking:** Closed; issue #6; branch `codex/feature/work-media-schema-6`; PR #50 merged into `develop` (`cc97ad4`); evidence: format, lint, 8 unit tests with 100% current core coverage, build, PostgreSQL integration 14 tests including migration/revert, npm audit 0, Compose migration/repeat with 30 product tables and ready 200, PR CI passed.

- [x] Migrate `CHECKLIST_TEMPLATE`, `TEMPLATE_REVISION`, `TEMPLATE_ITEM`, `SERVICE_OPERATION`, `OPERATION_CHECKLIST_ITEM`, `OPERATION_PART`, `MEDIA_ASSET`, `VISIT_MEDIA`, and `INTAKE_CAPTURE`.
- [x] Add revision/item ordering and status constraints, positive part quantity, same-visit media links, eligible deletion metadata, version, and search indexes.
- [x] Keep media storage keys private and published revision history referentially stable.
- [x] Test invalid associations, status/quantity checks, active uniqueness, and migration recovery.

### GE-007 — Migrate the canonical audit event table

**Dependencies:** GE-006. **Flows:** F6, F12, F15, F17. **Tracking:** Closed; issue #7; branch `codex/feature/audit-schema-7`; PR #51 merged into `develop` (`f1a86ad`); evidence: format, lint, 8 unit tests with 100% current core coverage, build, 16 PostgreSQL integration tests including migration/revert and role privileges, npm audit 0, Compose migration/repeat with 31 product tables and ready 200, PR CI passed.

- [x] Migrate append-only `AUDIT_EVENT` with tenant/global scope, actor, subject, visit/location/support grouping, before/after JSON, reason, request UUID, and server event time.
- [x] Add audit query indexes for timeline, subject history, and tenant administration; prohibit UPDATE/DELETE access for the application role.
- [x] Verify no duplicate history/amendment table and no hard-delete cascade that can erase business/audit history.
- [x] Test schema upgrade, query indexes, immutable-row privileges, and rollback or forward-fix.

### GE-008 — Implement tenant transaction context and RLS

**Dependencies:** GE-007. **Flows:** all tenant flows. **Tracking:** Closed; issue #8; branch `codex/feature/tenant-rls-8`; PR #53 merged into `develop` (`a1569f9`); evidence: format, lint, 8 unit tests with 100% current core coverage, build, 17 PostgreSQL integration tests including forged actor, pooled context, cross-location locking, role privilege and rollback checks, npm audit 0, Compose owner/tenant role split with 31 product tables and ready 200, PR CI passed.

- [x] Implement tenant-scoped transaction setup using `SET LOCAL` for tenant, actor, and request IDs; add action, reason, and server event instant on writes. Keep the tenant application DB role unable to bypass RLS.
- [x] Apply RLS to every tenant-owned table, composite tenant FKs to tenant relationships, and a separate authorized path for global platform operations.
- [x] Deny missing context, guessed IDs, cross-tenant joins, and direct repository calls outside the tenant scope; preserve tenant-wide reads and assigned-location write checks.
- [x] Verify context clears between pooled connections and concurrent requests, including failure/rollback cases.

### GE-009 — Implement the permission catalog and protected grants

**Dependencies:** GE-003, GE-008, GE-010. **Flows:** F1, F6, F14, F16, F17. **Tracking:** Closed; issue #9; branch `codex/feature/permission-catalog-9`; PR #55 merged into `develop` (`9abb1bc`); evidence: format, lint, 10 unit tests with 100% current domain/use-case coverage, clean build, 29 PostgreSQL/HTTP integration tests including nonowner two-tenant grants, existing-tenant default-role upgrade, active protected-admin invariant, concurrency and audit actions, npm audit 0, Compose migration/repeat with 36 catalog keys, narrow role function grant and ready 200, server/Android/macOS PR CI passed.

- [x] Seed the fixed, versioned ERD permission keys and default Reception, Technician, Chief, and protected Tenant Admin grants; authorize by keys and object state, never role name or client navigation. Platform provisioning wires the internal seeding helper in GE-105.
- [x] Implement tenant-scoped role, membership, and location grants with stable tuple uniqueness and audited grant/revoke/regrant on the same row; keep revoked grants outside general trash.
- [x] Enforce immediate permission revocation and locked-transaction protection for the last active Tenant Admin and protected role rights.
- [x] Test every default role, customized role, inactive membership/location, wrong-location write, simultaneous admin removal, and platform-rights isolation.

### GE-010 — Implement the canonical audit write path

**Dependencies:** GE-007, GE-008. **Flows:** F6, F12, F15, F17 and every write flow. **Tracking:** Closed; issue #10; branch `codex/feature/audit-write-path-10`; PR #54 merged into `develop` (`5c10655`); evidence: format, CJS Prettier, lint, 8 unit tests with 100% current core coverage, build, 21 PostgreSQL/HTTP integration tests including real tenant role writes, auth scope, support expiry under lock, redaction, server time and grant-specific actions, npm audit 0, Compose migration/repeat with 30 audit triggers, restricted tenant role and ready 200, server/Android/macOS PR CI passed.

- [x] Add database triggers for successful row INSERT/UPDATE/DELETE, including grant changes, publication, soft deletion, and restoration; exclude `AUDIT_EVENT` recursion and prohibit audit update/delete.
- [x] Populate tenant, actor snapshot, request UUID, subject, visit/location grouping, reason, before/after, and server UTC time from transaction context; redact hashes, tokens, and secrets.
- [x] Record sign-in/security events and platform support reads through centralized application paths because they have no matching row write; fail a support read if its audit insert fails. Authentication and support endpoint wiring remain with their owning issues.
- [x] Test one immutable event per auditable row write, atomic rollback, missing context rejection, multirow request grouping, wrong client clock, and global versus tenant event scope.

### GE-011 — Define `/api/v1` contracts and shared client behavior

**Dependencies:** GE-001, GE-002, GE-003, GE-008, GE-009. **Flows:** all. **Tracking:** Closed; issue #11; branch `codex/feature/api-contracts-11`; PR #56; merged develop `4d1a701`; evidence: server format/lint/build, 13 unit tests (100% current domain/use-case coverage), 34 PostgreSQL/HTTP integration tests, Flutter format/analyze/boundary checks and 13 tests, container build, and local Markdown links passed. No client minor has been deployed yet; the previous-minor health smoke test passes, while business API compatibility must be checked as those endpoints and client releases are introduced.

- [x] Establish OpenAPI generation, request validation, error envelopes, pagination/filter conventions, version preconditions, and client compatibility for current and previous deployed client minor versions.
- [x] Serialize all `bigint` IDs as decimal strings without passing through JavaScript `number`; send server timestamps as UTC ISO 8601 with `Z`, while appointment input requires an explicit UTC offset.
- [x] Define operation groups for sessions/memberships/locations/roles/permissions; customers/contacts/vehicles/associations; appointments; visits/handovers; templates/operations/checklist/parts/media; audit/timeline/trash; and platform tenants/support. Freeze method, route, payload, errors, and authorization in each owning issue's OpenAPI change.
- [x] Test ID round trips beyond JavaScript's safe range, offset conversion, wrong device clocks, `409` optimistic conflict, unauthorized access, and old-client compatibility.

### GE-012 — Establish CI and the three-agent integration gate

**Dependencies:** GE-001–GE-011. **Flows:** all. **Tracking:** Closed; issue #12; branch `codex/feature/ci-integration-gate-12`; PR #57 merged into `develop` (`f96a392`); baseline `4d1a701`; evidence: server format/lint/build, 13 unit tests with 100% current domain/use-case coverage, 35 PostgreSQL/HTTP integration tests including the full-chain security gate, server Docker build and npm audit 0; documentation parser lockfile install, five negative/positive fixture tests, 16 Markdown files and 45 Mermaid diagrams, docs npm audit 0, workflow YAML and diff checks passed. Server, documentation, Android, and macOS PR checks and all three merged-develop push workflows passed. GitHub branch protection and rulesets are unavailable on this private repository plan (API 403); the manager manually withholds merge on failed checks.

- [x] Add PR checks for NestJS format/lint, unit tests with at least 80% line and 70% branch coverage for domain/use-case code, PostgreSQL integration tests, production/container builds; Flutter format, analysis, architecture boundary tests, widget tests, and affected target builds; and documentation links/Mermaid/consistency.
- [x] Add server HTTP API tests for every changed endpoint: success, validation, authentication, authorization, tenant/location isolation, version conflict where applicable, and OpenAPI schema conformance. Make security regressions fail CI.
- [x] Provide reproducible two-tenant/two-location test fixtures, migration upgrade checks, and test commands in WORKFLOW once manifests exist.
- [x] Verify schema, RLS, permissions, and audit together before allowing domain write PRs to merge. Record shared-file ownership and the current merged `develop` baseline for all three lanes.
- [x] Acceptance: a failing security, build, or contract check blocks a PR; the manager can see each issue's evidence and merge readiness.

### GE-013 — Establish role-scoped TypeORM transaction context

**Dependencies:** GE-012, GE-101, GE-105, GE-302. **Flows:** all tenant flows. **Tracking:** Closed; issue #61; branch `codex/feature/typeorm-rls-61`; PR #64 merged into `develop` (`b56c438`); merged Server, Client (Android and macOS), and Documentation CI passed; issue #61 closed. Server format/lint/build, 42 unit tests with 97.08% line and 89.36% branch coverage, 80 PostgreSQL/HTTP integration tests, dependency audit with zero findings, non-root Docker/Compose startup, actual provisioned API and worker TypeORM role checks, and 19 Markdown/45 Mermaid checks passed. Existing `pg` runtime adapters remain transitional for GE-015.

- [x] Establish role-scoped TypeORM DataSources and a QueryRunner transaction that sets authenticated tenant, actor, request and write context once before data access, and supplies the same EntityManager to all operations. Keep tenant and privileged roles separate and preserve database RLS.
- [x] Use a representative TypeORM entity and transaction-bound repository to prove normal reads/writes pass through the scoped EntityManager; keep existing runtime adapters as explicit transitional work for GE-015.
- [x] Reject global manager/repository use for tenant work; guarantee commit, rollback and release without leaking context between pooled requests. Verify cleanup or eviction of connections poisoned by session-level settings after success and failure; fail closed if cleanup cannot be proven, without relying on private TypeORM driver internals. Keep PostgreSQL-specific native SQL minimal, parameterized and documented.
- [x] Test non-owner roles, two-tenant concurrent reads and writes, missing and forged context, direct repository isolation, audit/rollback, and pooled-connection reuse after success and failure. Run existing security, migration and HTTP regression gates.

### GE-014 — Map identity and security entities

**Dependencies:** GE-013. **Flows:** F1, F14, F16. **Tracking:** Closed; issue #62; branch `codex/feature/identity-entities-62`; PR #67 merged into `develop` (`c4f48ca`); merged Server, Client (Android and macOS), and Documentation CI passed; issue #62 closed. Server format/lint/build, 42 unit tests with 97.08% line and 89.36% branch coverage, 86 PostgreSQL/HTTP integration tests, zero dependency-audit findings, non-root Docker build, and 19 Markdown/45 Mermaid checks passed.

- [x] Map `actor`, `tenant`, `app_user`, `platform_admin`, `location`, `auth_session`, `tenant_membership`, `tenant_role`, `membership_location`, `membership_role`, `permission_definition`, `role_permission`, `platform_session`, `support_session`, `platform_auth_rate_limit`, and `platform_mfa_challenge` to TypeORM entities. Preserve migrated columns, lossless bigint strings, nullable metadata pairs, identity generation and lifecycle defaults.
- [x] Keep composite tenant foreign keys, uniqueness, indexes and checks authoritative in migrations; expose safe scalar references or relations without cascades, lazy loading, automatic soft deletion, or schema synchronization. GE-015 owns shared DataSource registration.
- [x] Test all 16 mappings against clean and historically upgraded PostgreSQL, including defaults, large IDs, role-scoped repository reads/writes, two-tenant RLS, audit, and absence of schema mutation.
- [x] Pass server format/lint, domain/application coverage, PostgreSQL integration, production/container builds, dependency audit and documentation checks; record any justified native SQL exception.

### GE-016 — Map customer, vehicle, appointment and visit entities

**Dependencies:** GE-013. **Flows:** F2–F6, F10–F12. **Tracking:** Closed; issue #65; branch `codex/feature/customer-visit-entities-65`; PR #71 merged into `develop` (`c498507`); merged Server, Client (Android and macOS), and Documentation CI passed; issue #65 closed. Server format/lint/build, 42 unit tests with 97.08% line and 89.36% branch coverage, 90 PostgreSQL/HTTP integration tests, zero dependency-audit findings, non-root Docker image build, and 19 Markdown/45 Mermaid checks passed.

- [x] Map `customer`, `customer_contact`, `vehicle`, `vehicle_customer`, `appointment`, `service_visit`, and `visit_handover` to TypeORM entities with lossless bigint strings, UTC instants, lifecycle metadata and exact migrated column/default/nullability types.
- [x] Preserve composite tenant foreign keys, partial uniqueness and history rules in migrations; use safe scalar references or relations without cascades, lazy loading, automatic soft deletion, or schema synchronization. GE-015 owns shared registration.
- [x] Test clean and historical migration parity, large-ID scoped repository writes/reads, two-tenant RLS, audit rollback, constraint/index retention, and absence of automatic schema mutation.
- [x] Pass server format/lint, domain/application coverage, PostgreSQL integration, production/container builds, dependency audit and documentation checks; record any justified native SQL exception.

### GE-017 — Map work, media and audit entities

**Dependencies:** GE-013. **Flows:** F4–F9, F11–F13, F15, F17. **Tracking:** Closed; issue #66; branch `codex/feature/work-media-audit-entities-66`; PR #73 merged into `develop` (`c665569`); merged Server, Client (Android and macOS), and Documentation CI passed; issue #66 closed. Server format/lint/build, 42 unit tests with 97.08% line and 89.36% branch coverage, 96 PostgreSQL/HTTP integration tests, zero dependency-audit findings, non-root Docker image build, and 19 Markdown/45 Mermaid checks passed.

- [x] Map `checklist_template`, `template_revision`, `template_item`, `service_operation`, `operation_checklist_item`, `operation_part`, `media_asset`, `visit_media`, `intake_capture`, and `audit_event` to TypeORM entities with lossless bigint strings, exact numeric quantities, UTC instants and lifecycle metadata.
- [x] Preserve composite tenant foreign keys, partial uniqueness, immutable audit rules and other constraints in migrations; use safe scalar references or relations without cascades, lazy loading, automatic soft deletion, or schema synchronization. GE-015 owns shared registration.
- [x] Test clean and historical migration parity, scoped repository reads/writes, large values, two-tenant RLS, append-only audit, constraint/index retention, and absence of emitted schema mutation.
- [x] Pass server format/lint, domain/application coverage, PostgreSQL integration, production/container builds, dependency audit and documentation checks; record any justified native SQL exception.

### GE-018 — Convert staff-authentication persistence to scoped TypeORM

**Dependencies:** GE-013, GE-014. **Flows:** F1. **Tracking:** Closed; issue #68; branch `codex/feature/staff-auth-orm-68`; PR #75 merged into `develop` (`eaa5c13`); merged Server, Client and Documentation CI passed; issue #68 closed. Server format/lint/build, 42 unit tests with 97.08% line and 89.36% branch coverage, 119 PostgreSQL/HTTP integration tests, zero dependency-audit findings, non-root Docker image, and 19 Markdown/45 Mermaid checks passed.

- [x] Implement a restricted staff-role QueryRunner/EntityManager adapter for global, preselection sign-in, sessions, password changes and their audit port; leave root wiring to GE-015.
- [x] Replace ordinary user/session CRUD with scoped repositories or QueryBuilder and restricted column projections. Preserve separate failed-login audit transactions, shared successful-login audit, server time and transaction cleanup.
- [x] Prove lock targets, lock-wait expiry, refresh replay/revocation, inactive membership and membership revoked during a lock wait in both the ORM and transitional adapters, wrong-role and overloaded-function denial, actor/audit scope, rollback and pooled-session cleanup with real PostgreSQL and HTTP regressions. Record only necessary parameterized PostgreSQL exceptions.
- [x] Pass format/lint, coverage, full PostgreSQL/HTTP suite, build, Docker, dependency audit and documentation checks before manager-approved commit and PR.

### GE-019 — Convert platform-authentication persistence to scoped TypeORM

**Dependencies:** GE-013, GE-014. **Flows:** F16. **Tracking:** Closed; issue #69; branch `codex/feature/platform-auth-orm-69`; PR #77 merged into `develop` (`9d1d305`); merged Server, Client (Android and macOS), and Documentation CI passed; issue #69 closed. Recorded local evidence: server format/lint/build, 42 unit tests with 97.08% line and 89.36% branch coverage, 144 PostgreSQL/HTTP integration tests, zero dependency-audit findings, and a non-root Docker image build. GE-022 (#76) owns the support lock-order migration; GE-015 owns runtime wiring.

- [x] Implement a distinct restricted platform-role QueryRunner/EntityManager adapter for account, MFA challenge, session and IP limiter persistence; leave root wiring and operator provisioning to GE-015 or their owning issues.
- [x] Use scoped repositories or QueryBuilder for ordinary CRUD while preserving encrypted MFA bytes, lossless IDs/steps, audit context, exact locks, post-lock expiry and bounded multi-instance rate limiting. Document test-backed PostgreSQL exceptions.
- [x] Test wrong-role and extra-grant denial, MFA replay and factor-rotation lock races, lockouts, redacted audit and rollback, token races, limiter rollover, concurrent poisoned-source handling and pooled-context cleanup with real PostgreSQL and existing HTTP contracts.
- [x] Pass format/lint, coverage, full PostgreSQL/HTTP suite, build, Docker, dependency audit and documentation checks before manager-approved commit and PR.

### GE-020 — Convert tenant permission and media persistence to scoped TypeORM

**Dependencies:** GE-013, GE-014, GE-017. **Flows:** F4, F5, F9, F14, F17. **Tracking:** Closed; issue #70; branch `codex/feature/permission-media-orm-70`; PR #80 merged into `develop` (`eac2aed`); merged Server, Client (Android and macOS), and Documentation CI passed; issue #70 closed. Manager review and independent QA passed after refresh onto `a7b7238`. Node 22.19.0 LTS/PostgreSQL 16.10 checks passed: format/lint, 42 unit tests (97.08% line, 89.36% branch coverage), all 164 PostgreSQL/HTTP tests, build, zero dependency-audit findings, non-root Docker/Compose startup, readiness and reconciliation smoke, five documentation fixtures and 19 Markdown/23 Mermaid checks. Review corrected the worker race-test hook and strengthened architecture negative fixtures; the corrected 20-test permission/media suite and architecture/unit checks passed independently, and mutation testing proves the post-query source-health guard prevents file deletion. Existing runtime adapters remain in use until GE-015.

- [x] Implement tenant-scoped TypeORM adapters for grant changes and media catalog CRUD and a separate restricted worker QueryRunner adapter for reconciliation; leave root wiring and shared source registration to GE-015.
- [x] Preserve composite tenant keys, last-admin and immediate revocation rules, active media filtering, audit/optimistic metadata, advisory lock order, post-lock permission checks, rollback versus ambiguous commit file handling and worker no-table privileges. Keep only justified parameterized SQL exceptions.
- [x] Test two-tenant denial, revocation during upload, last-admin race, worker privilege drift, referenced-file retention, orphan cleanup, lost COMMIT response and pooled connection cleanup; keep current permission/media regressions green.
- [x] Pass format/lint, coverage, full PostgreSQL/HTTP suite, non-root Docker/Compose, dependency audit and documentation checks before manager-approved commit and PR.

### GE-021 — Add a least-privilege audited support-read capability

**Dependencies:** GE-013, GE-014, GE-105. **Flows:** F16, F15. **Tracking:** Closed; issue #72; branch `codex/feature/support-read-capability-72`; PR #74 merged into `develop` (`89404fb`); merged Server, Client (Android and macOS), and Documentation CI passed; issue #72 closed. Server format/lint/build, 42 unit tests with 97.08% line and 89.36% branch coverage, 107 PostgreSQL/HTTP integration tests, zero dependency-audit findings, non-root Docker image, disposable Compose migration/role provisioning and ready health, both Compose configurations, and 19 Markdown/45 Mermaid checks passed.

- [x] Add a fixed PostgreSQL `SECURITY DEFINER` support-summary capability that hashes a raw unlogged platform bearer token inside the database, binds it to an active platform admin/session and matching single-tenant support session, checks nonblank reason and post-lock expiry, validates the application-server UTC audit time within 300 seconds of the post-lock database clock, and inserts exactly one audit event in the same transaction before returning minimal tenant metadata. GE-015 owns commit-before-response. No HTTP/UI endpoint is introduced here.
- [x] Provision a credential-separated support-only role with only schema USAGE and EXECUTE on this function in local and VPS example Compose migration jobs; deny direct table/sequence access and function execution to PUBLIC, platform-auth, tenant, staff and worker roles. Preserve tenant RLS and update the exact runtime role/function manifest.
- [x] Reserve migration `1800000000011` for this security change, document its PostgreSQL exception and forward-fix behavior, and test role grants, spoofed/cross-tenant IDs, expired/revoked sessions, blank reason, lock waits, audit failure/rollback and historical upgrade. GE-102 separately owns renumbering its unmerged checkpoint migration.
- [x] Pass format/lint, coverage, full restricted-role PostgreSQL/HTTP suite, Docker/Compose, dependency audit and documentation checks before manager-approved commit and PR.

### GE-022 — Align audited support-read lock order

**Dependencies:** GE-021. **Flows:** F16. **Tracking:** Closed; issue #76; branch `codex/feature/support-lock-order-76`; PR #81 merged into `develop` (`187a14a`) after all four required PR checks passed on reviewed head `a37a1a7` and current base `eac2aed`. Manager review and independent QA passed before commit/push. Node 22.19.0 LTS/PostgreSQL 16.10 checks passed: format/lint, 42 unit tests (97.08% line, 89.36% branch coverage), all 167 PostgreSQL/HTTP tests in one run, build, zero dependency-audit findings, non-root Docker image, isolated Compose migration/readiness, reconciliation and support-role privilege checks, five documentation fixtures and 19 Markdown/23 Mermaid checks. Merged Server and Documentation CI additionally passed; closure and dependent work do not wait for merged Client CI under the user's 2026-11-29 PR-CI-only delivery decision.

- [x] Replace the support-read function through forward-only migration `1800000000012` with administrator, platform-session, then support-session locks; revalidate the token and identity after locking without widening grants.
- [x] Verify concurrent account and session changes, post-lock expiry, atomic audit/rollback, restricted-role access and the historical GE-021 upgrade.
- [x] Run the server, PostgreSQL, container and documentation gates before manager review; GE-015 waits for this issue.

### GE-015 — Integrate scoped TypeORM adapters and remove legacy CRUD

**Dependencies:** GE-013, GE-014, GE-016, GE-017, GE-018, GE-019, GE-020, GE-021, GE-022. **Flows:** all. **Tracking:** Closed; issue #63; PR #82 merged into `develop` (`2ae2793`); issue closed and branch `codex/feature/scoped-orm-runtime-63` deleted locally and remotely. All four required Server, Client (Android/macOS) and Documentation PR checks passed on head `887f74d` and current base `187a14a`. Three GPT-5.6 Terra medium agents owned runtime/bootstrap, support adapter, and architecture/operator/worker lanes respectively; the manager reviewed and independently ran Node 22.19.0/PostgreSQL 16.10: format/lint/build, 54 unit tests (97.08% lines/89.36% branches), all 187 PostgreSQL/HTTP integration tests (repeated after final corrections), dependency audit (zero findings), container build and two non-root API instances with readiness/shared-media/reconciliation smoke, Compose validation, and five documentation fixtures plus 19 Markdown/23 Mermaid diagrams.

- [x] Register all GE-014/GE-016/GE-017 entities in role-separated DataSources with schema synchronization and automatic migrations disabled; wire GE-018/GE-019/GE-020 adapters and the GE-021 support-only source through the correct scoped EntityManager and own shared `main.ts`, modules and shutdown lifecycle. Keep first-tenant role/first-admin bootstrap in GE-106's separately authorized path; do not weaken tenant scope before active membership exists.
- [x] Retire or isolate the privileged owner-pool `security-audit.ts` and `platform-transaction.ts` read paths. Adapt support proof to the raw platform token and GE-021's fixed capability in a support-only scoped transaction; buffer its result until COMMIT succeeds. Remove or isolate legacy `pg.Pool` ordinary CRUD, preserving existing application ports, HTTP/OpenAPI contracts, support expiry, reason and same-transaction audit without broad platform or tenant table grants. Review offline platform-admin provisioning DML for TypeORM conversion or specific test-backed PostgreSQL exceptions.
- [x] Enforce the repository-only runtime boundary with negative fixtures rejecting global repositories/managers, second-pool tenant work, direct `pg` CRUD and transaction escape. For each retained PostgreSQL-specific statement, record its need and test in [SQL-EXCEPTIONS.md](SQL-EXCEPTIONS.md); parameterize it on the same QueryRunner.
- [x] Run full coverage, real PostgreSQL migration/RLS/audit and role tests, HTTP contracts, session/MFA replay and lock-wait expiry, permission revocation, media reconciliation, support-read authorization, concurrency/rollback, Docker/Compose and connection cleanup checks. GE-102 must rebase and repeat relevant QA before merge.

### GE-023 — Reconcile implementation status documentation

**Dependencies:** GE-019. **Flows:** all. **Tracking:** Closed; issue #78; branch `codex/chore/implementation-status-78`; PR #79 merged into `develop` (`a7b7238`); merged Server, Client (Android and macOS), and Documentation CI passed; issue #78 closed. Five documentation fixture tests, 19 Markdown files, 23 Mermaid diagrams, selected consistency checks and diff review passed before commit/push.

- [x] Reconcile introductory implementation status and GE-019's verified merged evidence without implying that remaining product workflows or GE-015 runtime integration are complete.
- [x] Replace the outdated duplicate master plan with an English index of maintained normative documents, preserving its link target.
- [x] Pass documentation fixture, link, Mermaid, consistency and diff checks; verify PR and merged-develop CI before closure.

## Epic A — Identity, tenant administration, and platform access

### GE-101 — Deliver staff sign-in, sessions, and first-login password change

**Dependencies:** GE-012. **Flows:** F1. **Tracking:** Closed; issue #13; branch `codex/feature/staff-auth-13`; PR #58 merged; develop `c3ea135` verified by Server, Client (Android/macOS), and Documentation CI. Local server, PostgreSQL/HTTP, client, container, and documentation checks passed; physical-device and OS secure-store smoke remain unverified.

- [x] Use `APP_USER`, `AUTH_SESSION`, `TENANT_MEMBERSHIP`, and `ACTOR`; store password/refresh-token hashes, enforce temporary-password expiry and mandatory first-login change, and support session revocation.
- [x] Define session sign-in, password-change, refresh, sign-out, and current-user API operations in OpenAPI with validation and failure responses; audit sign-ins/security events without exposing secrets.
- [x] Build Flutter sign-in and forced-change screens with loading, expired password, invalid credential, revoked session, and offline/network-error states.
- [x] Test deactivated users, expiry, concurrent refresh/revocation, actor time metadata, and absence of secrets in logs/audit.

### GE-102 — Deliver tenant and active-location selection

**Dependencies:** GE-101, GE-015. **Flows:** F1, F6. **Tracking:** Closed; issue #14; PR #83 merged into `develop` (`4e83f43`); exact head `0a8af2f` and current base `2ae2793` passed all four Server, Client (Android/macOS) and Documentation PR checks. Issue closed and `codex/feature/tenant-location-selection-14` deleted locally/remotely. Checkpoint `215f229` refreshed by three GPT-6.1 Terra medium agents. Manager review and independent QA used Node 22.19.0/PostgreSQL 16.10: clean dependency install, format/lint/build, 56 unit tests (97.28% lines/89.79% branches), all 197 PostgreSQL/HTTP integration tests, zero dependency-audit findings, Docker image build and fresh Compose startup of two non-root APIs with role provisioning, readiness, context contract and reconciliation; Flutter 3.50.1 lockfile resolution, format, client/platform analysis, 31 tests, layer checks and six boundary fixtures; five documentation fixtures, 19 Markdown files and 23 Mermaid diagrams. Android and macOS builds passed PR CI; physical-device/OS secure-store smoke remains unverified. Shared TR/EN/ES localization remains GE-108.

- [x] Adapt the checkpoint to the GE-015 TypeORM transaction and repository boundary, preserving authenticated context proof, role separation, RLS and revocation checks; rerun its integration and client QA after rebasing.
- [x] Renumber the checkpointed staff-context migration after GE-022's reserved `1800000000012` security migration before the GE-102 PR; verify historical upgrade order and rollback or forward-fix.
- [x] Use tenant membership and active `MEMBERSHIP_LOCATION` grants to list only the caller's tenants and locations; enforce server-side location on every ordinary write.
- [x] Define selection/context and permitted-location read operations in OpenAPI; reject stale, inactive, or unassigned selections.
- [x] Build the tenant chooser, location chooser, and persistent visible location header; re-evaluate selection after grant changes.
- [x] Test multi-membership selection, two-location reads, wrong-location writes, location deactivation, and immediate grant revocation.

### GE-103 — Deliver tenant user administration

**Dependencies:** GE-101, GE-102. **Flows:** F14. **Tracking:** Closed; issue #15; PR #85 merged into `develop` (`1dc5eb8`); exact head `3869ba4` and current base `4e83f43` passed all four Server, Client (Android/macOS) and Documentation PR checks. Issue closed and `codex/feature/tenant-user-administration-15` deleted locally/remotely. Shared authenticated read scope migration `1800000000014` and tenant user administration migration `1800000000015` are implemented. Independent Node 22.19.0/PostgreSQL 16.10 QA passed 57 unit tests (97.53% aggregate line coverage, 91.41% branch coverage), 201 integration tests, and a focused 21-test rerun after pagination validation and runtime registration review. Format, lint, production build, dependency audit and Docker image build passed. Fresh disposable Compose startup, migrations and role provisioning, non-root API, container-local readiness, authenticated route registration and reconciliation passed; host HTTP access was not verified. Flutter 3.50.1 lockfile, format, client/platform analysis, 40 tests and six boundary fixtures passed. Documentation checks passed (five fixtures, 19 Markdown files, 23 Mermaid diagrams). Android/macOS builds passed required PR CI; physical-device smoke remains unverified. Existing global identities are not enrolled from this flow; shared-identity credential resets are rejected. A login conflict does not disclose which identity or tenant owns the login. Read authorization checks current committed state at the start of the operation; already in-flight reads are not serialized with a later revocation. Shared localization is tracked by GE-108.

- [x] Implement tenant-scoped user/membership creation, edit, deactivate/reactivate, temporary password issue, and role/location assignment with `user.manage` and last-admin protection.
- [x] Define list/detail/create/update/status/credential and assignment API operations in OpenAPI; never expose hashes or another tenant's directory.
- [x] Build admin list, detail, create/edit, assignment, status, and validation/conflict states in Flutter.
- [x] Test two tenants, last-admin race, expired temporary password, role removal, and audited grant changes.

### GE-104 — Deliver tenant role, location, and settings administration

**Dependencies:** GE-102, GE-103. **Flows:** F14. **Tracking:** Closed; issue #16; PR #88 merged into `develop` (`a89d107`); exact head `f135289` and current base `cb6a5b4` passed all four required PR checks. Issue closed and `codex/feature/tenant-role-location-settings-16` deleted locally/remotely. Migration `1800000000016` adds restricted tenant settings read/update capabilities and requires tenant-role reprovisioning. Independent Node 22.19.0/PostgreSQL 16.10 QA: 74 unit tests (97.56% aggregate lines, 90.47% branches), 226 integration tests including authenticated role, location and settings HTTP, format, lint, build and dependency audit passed. Docker image, fresh disposable Compose migration/provisioning, non-root API, container-local readiness, route registration and media reconciliation passed; host HTTP readiness was not verified. Flutter 3.50.1 lockfile, formatting, client/platform analysis, 62 tests, six boundary fixtures, Android debug APK and macOS debug builds passed. Physical-device smoke remains unverified. Documentation checks passed (five fixtures, 19 Markdown files, 23 Mermaid diagrams). The settings flow edits name/default locale only; tenant lifecycle status remains read-only.

- [x] Implement configurable nonprotected roles and role-permission mapping; protect Tenant Admin and stable revoked grant tuples. Implement location create/edit/deactivate, and tenant settings without location trash.
- [x] Define role/catalog/grant, location, and settings list/detail/mutation API operations in OpenAPI, each guarded by its permission key and tenant scope.
- [x] Build role permission matrix, location management, settings, save/conflict/forbidden states, and immediate permission refresh in Flutter.
- [x] Test protected-role changes, grant/regrant history, last-admin protection, location deactivation, and denial despite hidden navigation.

### GE-105 — Deliver separate platform identity and MFA

**Dependencies:** GE-012. **Flows:** F16. **Tracking:** Closed; issue #17; PR #59 merged at `f87a298`; merged Server, Client, and Documentation CI passed. Local physical device and secure keychain smoke remain unverified.

- [x] Use `PLATFORM_ADMIN`, `PLATFORM_SESSION`, and platform `ACTOR` through a separate authentication/authorization path; require strong MFA and revocable sessions.
- [x] Define platform sign-in, MFA challenge/verify, refresh, sign-out, and current-admin API operations; keep platform rights out of tenant `ROLE_PERMISSION`.
- [x] Build the separate platform desktop login and MFA states, including denial, retry, expired challenge, and revoked session.
- [x] Test tenant-admin inability to use platform APIs, MFA enforcement, session expiry, and platform security audit events.

### GE-106 — Deliver tenant provisioning and first Tenant Admin

**Dependencies:** GE-103, GE-104, GE-105. **Flows:** F16. **Tracking:** Closed; issue #18; PR #91 merged into `develop` (`edb4fad`); exact head `5bc90b8` and current base `97b4bfc` passed all four required checks. Issue closed and `codex/feature/platform-tenant-provisioning-18` deleted locally/remotely. Migration `1800000000019`. Independent Node 22.19.0/PostgreSQL 16.10 QA: 96 unit tests (96.92% lines, 89.59% branches), 243 integration tests across 40 suites, format, lint, build and dependency audit passed. Real restricted-source HTTP provisioning, first-login password change, exact tenant/location selection, protected-role permissions, last-admin protection, duplicate-login rollback and audit redaction passed; the acceptance fixture seeds a valid platform session (MFA has separate existing tests). Docker image, disposable local Compose migration and directory-role provisioning, non-root readiness, platform/audit route registration and reconciliation passed; VPS example configuration checked. Flutter 3.50.1 lockfile, format, client/platform analysis, 90 tests, six boundary fixtures, Android and both macOS debug builds passed. Documentation checks passed (five fixtures, 19 Markdown files, 23 Mermaid diagrams). Physical-device/keychain and host HTTP smoke remain unverified.

- [x] Provision `TENANT`, initial location if required by the flow, protected Admin role/grants, first user/membership, and temporary credentials atomically through the platform path.
- [x] Define platform tenant list/detail/create API operations and failures in OpenAPI; prohibit partial provisioning and duplicate active identities.
- [x] Build platform overview and tenant/first-admin provisioning screens; show success and retryable failure states without displaying secrets after handoff.
- [x] Test rollback, audit coverage, first-login change, last-admin invariant, and cross-tenant separation.

### GE-107 — Deliver reasoned, time-limited support reads

**Dependencies:** GE-105, GE-106, GE-010. **Flows:** F16, F15. **Tracking:** Closed; issue #19; PR #93 merged into `develop` (`f7a198b`); exact head `fa17bc7` and current base `7b4f7f8` passed all four required checks. Issue closed and `codex/feature/reasoned-support-reads-19` deleted locally/remotely. Migration `1800000000021`. Independent Node 22.19.0/PostgreSQL 16.10 QA: 112 unit tests (97.18% lines, 89.97% branches), 256 integration tests across 43 suites, format, lint, build and dependency audit passed. Restricted lifecycle and audited-summary capabilities, precise UTC timestamps, real HTTP open/list/end/summary, tenant Admin inspection of the committed event, expiry/end concurrency, audit failure, unavailable tenant and denied ordinary business writes verified. Docker image, disposable Compose migration/role provisioning, non-root readiness, support and appointment route registration, reconciliation and VPS example configuration passed. Flutter 3.50.1 lockfile, format, client/platform analysis, 109 tests, six boundary fixtures, Android and both macOS debug builds passed. Documentation checks passed (five fixtures, 19 Markdown files, 23 Mermaid diagrams). Physical-device/keychain, host HTTP and live-server Flutter smoke remain unverified.

- [x] Use `SUPPORT_SESSION` bound to one tenant, reason, platform actor, and expiry; enforce read-only access and audit every support read before returning data.
- [x] Define support-session open/list/end and scoped read operations in OpenAPI, including expiry, forbidden write, and audit-failure responses. The summary is the fixed tenant metadata projection and uses a generic unavailable response for failed audited reads.
- [x] Build platform support-session creation, expiry, read-only detail, and audited-read views.
- [x] Test attempted writes, expired/ended sessions, other-tenant audit inspection, concurrent expiry/end, and read failure when audit persistence fails.

### GE-108 — Complete shared client localization and accessibility

**Dependencies:** GE-102, GE-104, GE-105. **Flows:** F1–F17. **Tracking:** Closed; issue #20; PR #94 merged into `develop` (`269d3b5`); exact head `d953a9d` and current base `f7a198b` passed all four required checks. Issue closed and `codex/feature/client-localization-accessibility-20` deleted locally/remotely. Independent Flutter 3.50.1 QA passed lockfile resolution, format, client and platform analysis, 155 widget/unit tests, layer boundaries and six boundary fixtures, Android and both macOS debug builds. Automated widget evidence covers Turkish, English and Spanish, mobile and desktop navigation, sign-in keyboard traversal, live error semantics, permission denial, 2× mobile workflow text and the English sign-in text-contrast guideline. Existing appointment offset/microsecond and device-local display tests pass. Documentation checks passed (five fixtures, 19 Markdown files, 23 Mermaid diagrams). Physical-device, screen-reader and comprehensive contrast checks and other target builds remain unverified. Future product screens, including the ordinary visit timeline, must use the same locale and accessibility conventions as they are implemented.

- [x] Localize implemented service and platform UI, validation, audit labels, and checklist template labels in Turkish, English, and Spanish; leave staff-entered text and canonical API values unchanged.
- [x] Verify representative responsive mobile steps and desktop panels, keyboard/focus order, semantic labels, error announcements, contrast, and permission-denied states with automated widgets; device limitations are recorded above.
- [x] Render API UTC instants in device local time; keep appointment input offset explicit and avoid a separate general time-zone setting.
- [x] Run equivalent widget visual checks and representative screen navigation in all three locales and supported sizes.

### GE-109 — Align the HTML prototype with accepted contracts

**Dependencies:** GE-104, GE-108. **Flows:** F1–F17. **Tracking:** Closed; issue #21; PR #96 merged into `develop` (`2405287`); exact head `6b83772` and current base `938aa84` passed all four required checks. Issue closed and `codex/feature/prototype-contract-parity-21` deleted locally/remotely. Discrepancies and verification are recorded in the prototype README. Protected Admin deletion defaults, locale-dependent navigation/title/labels, sign-in and provisioning, TOTP wording, support summary and simulated credential handoff now align with accepted contracts. Node 22.19.0 syntax and smoke (all primary flows, TR/EN/ES, default/custom grants and local assets) passed. Independent Chromium checks passed 252 navigation combinations at 314/320/390/1000 pixels and 12 inter-page link navigations at 320/1000 pixels across three locales; form and file-input overflow corrected. Representative visual and form interaction checked separately. Documentation checks passed (five fixtures, 19 Markdown, 23 Mermaid). Secondary-state, physical-device and assistive-technology verification remain nonexhaustive.

- [x] Compare prototype navigation, states, defaults, and permissions against the normative docs and implemented Flutter flows; log discrepancies before changing the prototype.
- [x] In particular, reconcile the prototype's staff `appointment.delete`, `customer.delete`, and `vehicle.delete` defaults with the ERD rule that these default to protected Tenant Admin.
- [x] Keep prototype sample actions clearly labeled as simulation with no authentication, OCR engine, API, or persistence.
- [x] Test navigation for F1–F17, all three languages, responsive layouts, and prototype links/assets.

## Epic B — Customer, appointment, and visit journey

### GE-201 — Deliver person and organization customer records

**Dependencies:** GE-102. **Flows:** F3, F11. **Tracking:** Closed; issue #22; PR #86 merged into `develop` (`6fe54ee`); exact head `ff4c6f3` and current base `1dc5eb8` passed all four required Server, Client (Android/macOS) and Documentation PR checks. Issue closed and `codex/feature/customer-records-22` deleted locally/remotely. Independent refreshed QA: Node 22.19.0/PostgreSQL 16.10, 65 unit tests (97.26% lines, 89.55% branches), 208 integration tests, format, lint, build and dependency audit passed. Docker image and disposable Compose migration/provisioning, non-root API, container-local readiness, user/customer route registration and reconciliation passed. Flutter 3.50.1 lockfile, format, client/platform analysis, 48 tests and six boundary fixtures passed. Documentation checks passed (five fixtures, 19 Markdown files, 23 Mermaid diagrams). Android/macOS builds passed required PR CI; physical-device smoke remains unverified. The shared read boundary and migrations 0014/0015 are delivered by GE-103; no additional customer migration was needed.

- [x] Implement `CUSTOMER` and `CUSTOMER_CONTACT` constraints: person name/phone; organization name and exactly one active primary contact with name/phone; optional email, national ID, and tax ID.
- [x] Define tenant-wide customer search/list/detail/create/update and contact operations in OpenAPI with `customer.*` permissions, duplicate suggestions, and soft-deleted exclusion.
- [x] Build search, possible-match, person/organization forms, contact selection, detail, and validation/forbidden states.
- [x] Test two tenants, cross-location reads, optional fields, duplicate warnings without automatic merge, sensitive-field filtering, and concurrent updates.

### GE-202 — Deliver vehicles and effective-dated customer association

**Dependencies:** GE-201. **Flows:** F3, F11. **Tracking:** Closed; issue #23; PR #89 merged into `develop` (`822da2b`); exact head `143893b` and current base `a89d107` passed all four required PR checks. Issue closed and `codex/feature/vehicle-customer-association-23` deleted locally/remotely. No migration required. Independent Node 22.19.0/PostgreSQL 16.10 QA: 79 unit tests (97.66% lines, 90.84% branches), 232 full integration tests and subsequent seven-test vehicle suite including soft-deleted exclusion/VIN reuse, format, lint, build and dependency audit passed. Docker image, disposable Compose migration/provisioning, non-root container-local readiness, vehicle route registration and reconciliation passed. Flutter 3.50.1 lockfile, formatting, analysis, 74 tests, six boundary fixtures, Android debug APK and macOS debug builds passed. Documentation checks passed (five fixtures, 19 Markdown files, 23 Mermaid diagrams). Physical-device and host HTTP smoke remain unverified. Actual pickup-versus-edit concurrency remains GE-208/209 QA using the shared vehicle lock order defined in the API contract.

- [x] Implement `VEHICLE` and `VEHICLE_CUSTOMER`: required free-text plate, optional unique active VIN, one current primary customer, retained prior associations, and post-delivery amendment lock.
- [x] Define vehicle search/list/detail/create/pre-delivery update and customer-link operations in OpenAPI; enforce tenant scope and `vehicle.*` keys.
- [x] Build vehicle matching, foreign-plate entry, absent-VIN warning, potential duplicates, association confirmation, and history states.
- [x] Test active VIN conflicts, nonunique plates, association transition, prior history, soft-deleted exclusion, and update denial after first delivery.

### GE-203 — Deliver minimal appointments and UTC scheduling

**Dependencies:** GE-201, GE-202. **Flows:** F2. **Tracking:** Closed; issue #24; PR #92 merged into `develop` (`7b4f7f8`); exact head `3de9c9e` and current base `edb4fad` passed all four required checks. Issue closed and `codex/feature/appointments-utc-scheduling-24` deleted locally/remotely. No migration required. Independent Node 22.19.0/PostgreSQL 16.10 QA: 101 unit tests (97.03% lines, 89.40% branches), 248 integration tests across 41 suites, format, lint, build and dependency audit passed. Real appointment HTTP tests cover equivalent positive/negative offsets, exact UTC microseconds, server clock metadata, invalid client lifecycle fields, location/tenant permission checks, optimistic concurrency and canceled/converted guards; conversion uses a linked-visit fixture until GE-205. Docker image, disposable Compose migrations/provisioning, non-root readiness, appointment and platform route registration and reconciliation passed. Flutter 3.50.1 lockfile, format, client/platform analysis, 99 tests, six boundary fixtures, Android and both macOS debug builds passed; local-time widget regression also passed with Istanbul and New York TZ settings. Documentation checks passed (five fixtures, 19 Markdown files, 23 Mermaid diagrams). Physical-device, host HTTP and live-server Flutter smoke remain unverified.

- [x] Implement `APPOINTMENT` with contact name/phone, required reason, optional plate/customer/vehicle, location, `scheduled_at`, and scheduled/canceled/converted states.
- [x] Define list/detail/create/update/cancel API operations and location/date filters in OpenAPI; parse only offset-bearing ISO 8601 appointment input in server code and return UTC `Z` timestamps.
- [x] Build list, filter, form, edit/cancel, optional matching, and local-time display states without requiring master records at booking.
- [x] Test missing/invalid offset, equivalent timestamps in two offsets and local display in two host TZ settings, server-generated lifecycle times, cancellation versus deletion, location permissions, version conflict, and UTC round trip. Physical-device zone/clock testing remains unverified.

### GE-204 — Deliver plate, VIN, and odometer capture

**Dependencies:** GE-202, GE-207. **Flows:** F4. **Tracking:** Planned; issue #28; branch —; PR —; evidence —.

- [ ] Implement mobile camera OCR as a candidate only for plate/VIN/odometer, with explicit confirm/correct action; use manual fallback on failure. Desktop uses manual entry and optional attachment.
- [ ] Define intake image upload/confirmation and `INTAKE_CAPTURE` provenance contract in OpenAPI; persist candidate, confirmed value, decision, actor, and source asset only after confirmation.
- [ ] Build camera permission, preview, candidate, correction, failed-read, manual, and desktop attachment states.
- [ ] Test success/correction/failure, invalid odometer, absent VIN, foreign plate, and source image attached to the eventual intake.

### GE-205 — Deliver appointment arrival and walk-in intake

**Dependencies:** GE-202, GE-203. **Flows:** F5. **Tracking:** Closed; issue #25; PR #95 merged into `develop` (`938aa84`); reviewed head `ce1da63` and current base `269d3b5` passed all four required checks. Issue closed and `codex/feature/appointment-walk-in-intake-25` deleted locally/remotely. No migration or new role grants required. Independent Node 22.19.0/PostgreSQL 16.10 QA: 121 unit tests (96.98% lines, 90.10% branches), 258 integration tests across 43 suites, format, lint, build and dependency audit passed. Verified current customer/vehicle preview, transaction-scoped staff attribution, exact UTC timestamps, same-location and direct intake, unique concurrent conversion, permission and location boundaries, and rollback of visit, handover, appointment and audit changes. Docker image, fresh disposable Compose migrations/role provisioning, non-root readiness, intake and support OpenAPI route registration, reconciliation and VPS example configuration passed. Independent Flutter 3.50.1 lockfile, format, client/platform analysis, 176 tests, layer checks and six boundary fixtures, Android and both macOS debug builds passed. Intake review verifies the server-resolved pair; a malformed or mismatched creation result prevents replay. TR/EN/ES mobile/desktop views and guarded navigation are tested. Documentation checks passed (five fixtures, 19 Markdown files, 23 Mermaid diagrams). Physical-device, host HTTP and live-server Flutter smoke remain unverified.

- [x] Implement transactional `SERVICE_VISIT` and drop-off `VISIT_HANDOVER` creation with resolved current customer/vehicle, fixed active location, complaint, odometer or unavailable reason, drop-off name/phone, and server actor/time.
- [x] Define appointment-to-intake and walk-in preview/create API operations in OpenAPI; enforce unique non-null appointment-to-visit conversion at the appointment's location, use direct intake for an arrival elsewhere, and avoid repeated appointment data entry.
- [x] Build guided manual intake, match/create continuation, contact, odometer, complaint, and confirmation screens for mobile and desktop; media and OCR integration arrive in GE-207 and GE-204.
- [x] Test concurrent arrival creates exactly one visit, missing contact/odometer reason, mismatched vehicle owner, failed transaction rollback, same-location conversion, wrong-location direct intake, and cross-location write denial.

### GE-206 — Deliver filtered visit list and detail

**Dependencies:** GE-205. **Flows:** F6. **Tracking:** Closed; issue #29; branch `codex/feature/filtered-visit-detail-29`; PR #97 merged into `develop` (`de9d738`); all four required PR checks passed, issue closed and branch deleted. No migration or role grants required. Independent Node 22.19.0/PostgreSQL 16.10 QA: 130 unit tests (97.04% lines, 90.48% branches), 258 integration tests across 43 suites, format, lint, build and dependency audit passed. HTTP coverage verifies tenant-wide reads, exact UTC opening-time filters, historical snapshots and handover redaction, both edit permissions, location and state checks, optimistic concurrency and audit; historical close/cancel states use database-valid fixtures until GE-208. Docker image, fresh disposable Compose migration/provisioning, non-root readiness, visit route registration, reconciliation and VPS configuration passed. Independent Flutter 3.50.1 lockfile, format, client/platform analysis, 187 tests, layer check and six boundary fixtures, Android and both macOS debug builds passed. Explicit reload is required after uncertain edits and conflicts; context/permission changes clear stale detail. Work, media and timeline slots identify their pending features. Physical-device and live-server Flutter smoke remain unverified.

- [x] Define tenant-wide visit list/detail operations with location/date/status filters and related operation/media/timeline slots; retain immutable visit location and open/closed/canceled states.
- [x] Enforce `visit.read` for tenant-wide reading and assignment plus permission/state for writes; a visit has no owner or work-board assignment.
- [x] Build filtered list, open/historical detail, empty/loading/forbidden/conflict states and visible location; work/history slots will be connected by their owning issues.
- [x] Test two locations, guessed IDs, canceled/closed visibility, stale writes, and response redaction.

### GE-207 — Deliver visit intake media and storage linkage

**Dependencies:** GE-205, GE-302. **Flows:** F4, F5, F6. **Tracking:** Implemented; issue #27; branch `codex/feature/visit-intake-media-27`, refreshed base `de9d738`; PR CI pending. Migration `1800000000022` preserves historical nullable upload keys and reserves each present key across soft deletion. Independent Node 22.19.0/PostgreSQL 16.10 QA passed: 138 unit tests (96.67% lines, 90.42% branches), 269 integration tests across 44 suites, format, lint, build and dependency audit. Tests cover historical migration upgrade/down/up, authorization and state, concurrent replay, rollback and uncertain commit, reconciliation, missing/corrupt files and two production API instances sharing private media. Docker image, disposable Compose migration/provisioning, non-root readiness, OpenAPI routes, reconciliation and VPS configuration passed. Independent Flutter 3.50.1 lockfiles, formatting, client/platform analysis, 203 tests, layer check and six boundary fixtures, Android, unsigned iOS and both macOS debug builds passed. Documentation checks passed (5 fixtures, 19 Markdown files, 23 diagrams). Physical-device, Linux/Windows builds, live-server Flutter smoke and operational backup/restore remain unverified.

- [x] Link private `MEDIA_ASSET` metadata through `VISIT_MEDIA` to intake; validate same tenant/visit and opaque storage keys. Confirmed `INTAKE_CAPTURE` source-image provenance remains part of GE-204.
- [x] Define authorized upload/preview/download operations with atomic intake linkage in OpenAPI, media validation, size/type errors, and no public file paths.
- [x] Build intake image preview, attachment progress/retry, and authorized detail viewing.
- [x] Test rollback/orphan reconciliation, two-instance retrieval, cross-tenant denial, closed-visit lock, and missing-file handling.

### GE-208 — Deliver pickup, close, and cancel

**Dependencies:** GE-206, GE-306, GE-307. **Flows:** F10. **Tracking:** Planned; issue #33; branch —; PR —; evidence —.

- [ ] Close with result summary, pickup name, authenticated delivering staff, server time, and a reason for pending checklist items; set immutable `closed_at` and lock ordinary writes.
- [ ] Cancel with mandatory reason and no pickup event; authorize close/cancel by permission keys, not role names.
- [ ] Define close/cancel API actions and `VISIT_HANDOVER` pickup response in OpenAPI; build review, pending-item warning, pickup, cancellation, success/conflict states.
- [ ] Test Chief/custom grants, missing reason, concurrent closure, no duplicate pickup, cancellation without `closed_at`, and audit timeline.

### GE-209 — Deliver linked visits across locations

**Dependencies:** GE-208. **Flows:** F5, F6, F10, F11. **Tracking:** Planned; issue #34; branch —; PR —; evidence —.

- [ ] Close the source visit at location A with transfer reason and open a new `SERVICE_VISIT` at B using `previous_visit_id`; never move the original visit's location.
- [ ] Define transfer/linked-create API actions and authorization for both locations in OpenAPI; reject inactive/unassigned destination or incomplete source state.
- [ ] Build linked-visit navigation and actual-location labels in lists, detail, and history.
- [ ] Test chain integrity, concurrent transfer, immutable source `closed_at`, tenant boundary, and missing B assignment.

### GE-210 — Deliver customer, vehicle, and service history

**Dependencies:** GE-202, GE-206, GE-303. **Flows:** F11. **Tracking:** Planned; issue #36; branch —; PR —; evidence —.

- [ ] Query current and prior vehicle-customer links, visits at actual locations, operations, and permission-filtered audit timeline without a second history table.
- [ ] Define customer/vehicle/visit history read operations and filters in OpenAPI; limit sensitive audit fields by viewer permission.
- [ ] Build customer card, vehicle association history, location-labeled visit history, and operation/timeline drill-down.
- [ ] Test person/company journeys, cross-location read, deleted master references, actor names, and no cross-tenant leakage.

### GE-211 — Deliver reasoned locked-record amendments

**Dependencies:** GE-208, GE-210, GE-303. **Flows:** F12. **Tracking:** Planned; issue #37; branch —; PR —; evidence —.

- [ ] Allow only `visit.amend_closed` or `vehicle.amend_delivered` for the respective record, with mandatory reason, version check, and atomic guarded update plus trigger audit before/after.
- [ ] Define amendment preview/submit operations in OpenAPI; prohibit ordinary edits to closed visits and delivered vehicle master data.
- [ ] Build old/new comparison, reason, confirmation, conflict, and audit-result states.
- [ ] Test absent reason, wrong permission, stale version, immutable original `closed_at`, and complete audit old/new/actor/request data.

## Epic C — Templates, media, operations, and record history

### GE-301 — Deliver draft and published maintenance templates

**Dependencies:** GE-102. **Flows:** F13, F7. **Tracking:** Closed; issue #30; PR #87 merged into `develop` (`cb6a5b4`); exact head `fa53da7` and current base `6fe54ee` passed all four required Server, Client (Android/macOS) and Documentation PR checks. Issue closed and `codex/feature/maintenance-templates-30` deleted locally/remotely. Shared authenticated read boundary and migrations 0014/0015 are delivered by GE-103; no additional template migration was needed. Independent refreshed QA: Node 22.19.0/PostgreSQL 16.10, 73 unit tests (97.35% aggregate lines, 89.74% branches; template application service 100% lines and branches), 216 integration tests, format, lint, build and dependency audit passed. Docker image and disposable Compose migrations/provisioning, non-root API, container-local readiness, user/customer/template route registration and reconciliation passed. Independent Flutter 3.50.1 lockfile, format, client/platform analysis, 56 tests and six boundary fixtures passed on the exact reviewed head after transport reconciliation. Android and both macOS builds passed final required PR CI. Documentation checks passed (five fixtures, 19 Markdown files, 23 Mermaid diagrams). Physical-device smoke remains unverified; shared localization remains GE-108.

- [x] Implement `CHECKLIST_TEMPLATE`, `TEMPLATE_REVISION`, and `TEMPLATE_ITEM`, three-language labels, revision numbers, optional mileage suggestion threshold, draft/published status, and published freeze.
- [x] Define template list/detail/create/draft-edit/publish operations in OpenAPI under `template.manage`; expose published revisions for operation selection.
- [x] Build template list, three-language editor, item ordering, publish confirmation, locked revision, and conflict states.
- [x] Test publication immutability, existing operation snapshot stability, draft deletion eligibility, revision uniqueness, and audit publication time.

### GE-302 — Deliver the private media storage port

**Dependencies:** GE-012. **Flows:** F4, F5, F9. **Tracking:** Closed; issue #26; branch `codex/feature/private-media-port-26`; PR #60 merged into `develop` (`c22bbbf`); merged Server, Client (Android and macOS), and Documentation CI passed; issue #26 closed. Server format/lint/build, 41 unit tests with 97.08% line and 89.36% branch coverage, 70 PostgreSQL integration tests, zero dependency-audit findings, non-root Docker/Compose startup, restricted reconciliation, two-container shared-volume access, and 18 Markdown/45 Mermaid checks passed. HTTP upload/download integration belongs to GE-207 and GE-308.

- [x] Define storage port and private shared externally mounted HDD adapter using opaque keys; keep an S3-compatible adapter seam without implementing the later adapter.
- [x] Validate MIME/size/content, checksum and metadata, access authorization, upload failure recovery, and reconciliation of orphaned file/DB state.
- [x] Define the common media upload/download contract for owning feature APIs; no public path or machine-specific mount location appears in responses or logs.
- [x] Test two stateless API instances sharing media, failed DB commit cleanup, forbidden download, missing file, and non-root mount access.

### GE-303 — Deliver permission-filtered audit timeline

**Dependencies:** GE-010, GE-206. **Flows:** F6, F11, F15. **Tracking:** Planned; issue #35; branch —; PR —; evidence —.

- [ ] Project `AUDIT_EVENT` by visit and request ID into localized, actor/time-stamped timeline entries; redact sensitive before/after fields for ordinary staff.
- [ ] Define timeline list/detail operations and filters in OpenAPI under visit/history permissions; preserve UTC output for device-local display.
- [ ] Build visit timeline states, grouped multirow action detail, and empty/forbidden states in Flutter.
- [ ] Test source-of-truth equality, actor rename/deactivation snapshot, grouped requests, location scope, and no raw secret/sensitive leak.

### GE-304 — Deliver tenant Admin audit inspection

**Dependencies:** GE-010, GE-104. **Flows:** F15. **Tracking:** Closed; issue #38; PR #90 merged into `develop` (`97b4bfc`); exact head `ddf7a2d` and current base `822da2b` passed all four required checks. Issue closed and `codex/feature/tenant-audit-inspection-38` deleted locally/remotely. No migration required. Independent Node 22.19.0/PostgreSQL 16.10 QA: 83 unit tests (96.76% lines, 88.64% branches), 237 integration tests across 38 suites, format, lint, build and dependency audit passed. Earlier intermittent HTTP socket failures did not recur after four suites adopted a single loopback listener per suite; the Linux rerun was limited by container memory. Docker image, disposable Compose migrations/provisioning, non-root API readiness, audit route registration and reconciliation passed. Flutter 3.50.1 lockfile, format, analysis, 81 tests, six boundary fixtures, Android and macOS debug builds passed. Documentation checks passed (five fixtures, 19 Markdown files, 23 Mermaid diagrams). Physical-device and host HTTP smoke remain unverified. Support-event inspection uses a database fixture; actual support operation and ordinary staff timeline comparisons remain GE-107 and GE-303 integration work.

- [x] Define tenant-scoped audit list/detail with actor, time, location, subject, action, reason, old/new, and request ID filters in OpenAPI under `audit.read`.
- [x] Build filterable audit list and detail with sensitive-field controls, pagination, and local-time display.
- [x] Test tenant isolation, immutable audit rows, global sign-in event exclusion, tenant-scoped support-event inspection and permission denial. End-to-end support reads and ordinary staff timeline comparisons remain GE-107 and GE-303.

### GE-305 — Deliver tenant trash and restoration

**Dependencies:** GE-104, GE-203, GE-301, GE-306, GE-307, GE-308. **Flows:** F9, F13, F17. **Tracking:** Planned; issue #40; branch —; PR —; evidence —.

- [ ] Soft-delete only eligible customer, vehicle, unconverted erroneous appointment, nonprotected role, draft template, and open-visit operation/part/media-link rows. Keep assignment revocation in administration, not trash.
- [ ] Define tenant trash list/detail/delete/restore API operations in OpenAPI under entity permission plus `trash.read`/`trash.restore`; expose deletion actor/time and location where applicable.
- [ ] Build filter, inspection, restore, conflict, and forbidden states; show UTC deletion time locally.
- [ ] Recheck active uniqueness, references, visit state, location, and protected/history constraints atomically; test conflict leaves row deleted and successful restore clears deletion pair, updates editor pair, and audits both actions.

### GE-306 — Deliver maintenance operation and checklist

**Dependencies:** GE-206, GE-301. **Flows:** F7. **Tracking:** Planned; issue #31; branch —; PR —; evidence —.

- [ ] Implement maintenance `SERVICE_OPERATION` and `OPERATION_CHECKLIST_ITEM` snapshot from a worker-confirmed published revision; mileage only suggests a template.
- [ ] Define create/read/update and checklist item state operations in OpenAPI with `checklist.apply`, `checklist.update`, and open-visit/location authorization.
- [ ] Build template choice, checklist item pending/done/not-applicable states, required reason, general notes, actor/time, and stale-edit feedback.
- [ ] Test published-only selection, frozen labels after template change, per-item actors, invalid not-applicable reason, and closed/wrong-location denial.

### GE-307 — Deliver free operations and open-visit updates

**Dependencies:** GE-206. **Flows:** F8. **Tracking:** Planned; issue #32; branch —; PR —; evidence —.

- [ ] Implement free `SERVICE_OPERATION` with short title, a required note at this stage, no operation owner, and actual actor/time on every contribution; GE-308 adds image-only and optional part paths to complete the final note-or-image rule.
- [ ] Define create/read/update operations in OpenAPI under `operation.create`/`operation.update_open`; keep the contract compatible with GE-308's image alternative and validate the current note requirement in the transaction.
- [ ] Build title, note, review, save, edit, and validation states for mobile and desktop.
- [ ] Test note-only, empty-content rejection, concurrent update, open/location permissions, and timeline event; GE-308 tests image-only.

### GE-308 — Deliver replaced parts and operation media links

**Dependencies:** GE-207, GE-306, GE-307. **Flows:** F7, F8, F9. **Tracking:** Planned; issue #39; branch —; PR —; evidence —.

- [ ] Implement `OPERATION_PART` and operation `VISIT_MEDIA` links with same-visit constraints, name, positive quantity, optional code, private preview, and no inventory/price/invoice effect.
- [ ] Define part create/update/remove and operation media upload/link/void operations in OpenAPI under work/media permissions; represent removal as audited soft deletion.
- [ ] Complete the free-operation note-or-image invariant and build image preview/progress, part form, operation attachments, void confirmation, and recoverable failure states.
- [ ] Test image-only free operation, invalid quantity, cross-visit/cross-tenant asset link, shared-file retrieval, closed-visit denial, and deleted-link exclusion.

### GE-309 — Complete service-work actor, audit, and restore integration

**Dependencies:** GE-303, GE-305, GE-306, GE-307, GE-308. **Flows:** F7–F9, F15, F17. **Tracking:** Planned; issue #41; branch —; PR —; evidence —.

- [ ] Verify operation/checklist/part/media writes and soft deletions produce the single audit stream, grouped timeline, actual actor/time, and correct trash entries without duplicate manual events.
- [ ] Check restore of open-visit child records and rejection after closure or changed location/constraints.
- [ ] Run multi-actor, concurrent edit, cross-location, and two-tenant end-to-end service-work scenarios.
- [ ] Acceptance: every F7–F9 action has matching server authorization, OpenAPI contract, UI state, audit event, and regression test.

## Epic 4 — Integration, operations, and pilot readiness

### GE-401 — Run complete security and data acceptance suite

**Dependencies:** GE-107, GE-211, GE-309. **Flows:** F1–F17. **Tracking:** Planned; issue #42; branch —; PR —; evidence —.

- [ ] Run two-tenant/two-location isolation, guessed-ID/direct-repository denial, immediate revocation, last-admin race, version conflicts, and decimal-string `bigint` round trips across concurrent instances; verify every endpoint's API and authorization tests plus the server coverage gate.
- [ ] Verify server UTC metadata with wrong device clock, offset appointment conversion, UTC API output/local display in different device zones, and paired lifecycle actor/time invariants.
- [ ] Verify all auditable row writes, rollback, redaction, support reads, published freeze, protected deletion denial, restoration conflicts, and one-visit-per-appointment uniqueness.
- [ ] Record commands, environment, failures, fixes, and final passing evidence in this task and the issue.

### GE-402 — Package clients and validate end-to-end screens

**Dependencies:** GE-108, GE-109, GE-401. **Flows:** F1–F17. **Tracking:** Planned; issue #43; branch —; PR —; evidence —.

- [ ] Build and validate the private Android APK and macOS/Windows/Linux service desktop packages plus separate platform desktop package; plan registered-device iOS pilot after the primary pilot.
- [ ] Run actual Android camera/OCR success/correction/failure, intake-to-delivery, staff/admin permissions, three locales, desktop manual intake, platform MFA/support, and responsive/accessibility smoke tests.
- [ ] Keep signing credentials out of the repository and record target-specific limitations rather than claiming unsupported builds passed.
- [ ] Acceptance: each affected target's format/analyze/test/build gate and device/desktop smoke result is recorded.

### GE-403 — Prepare VPS operations, backups, and restore

**Dependencies:** GE-302, GE-401. **Flows:** all server-backed flows. **Tracking:** Planned; issue #44; branch —; PR —; evidence —.

- [ ] Build `infra/` VPS deployment configuration using a versioned API image and Docker Compose; validate non-root runtime, shared external HDD mount, health checks, synchronized server clocks, secret injection, and two stateless API instances.
- [ ] Configure encrypted off-site PostgreSQL and media backups, retention and restore runbook; perform and record a database-plus-media restore test.
- [ ] Document migration compatibility, rollback/forward-fix, incident checks, and observability without personal paths, usernames, or secrets in remote artifacts.
- [ ] Acceptance: restored data and media support the key tenant workflows and two-instance file access.

### GE-404 — Verify pilot and close the V1 implementation backlog

**Dependencies:** GE-401, GE-402, GE-403. **Flows:** F1–F17. **Tracking:** Planned; issue #45; branch —; PR —; evidence —.

- [ ] Run the accepted one-tenant/one-location pilot without hard-coding those limits; verify core journey from appointment through history and separate platform administration.
- [ ] Recheck all issue/PR links, merged `develop` state, CI, open blockers, screen-flow matrix, API inventory, ERD coverage, and documentation consistency.
- [ ] Record the later registered-device iOS pilot as a client distribution check only when its build and device evidence exist; do not mark it complete early.
- [ ] Leave release branch, tag, production deployment, publication, and `main` merge for a separately authorized release decision.

## Coverage index

| Flow | Primary tasks | Tables or persistent source |
| --- | --- | --- |
| F1 sign-in/location | GE-101, GE-102 | `APP_USER`, `AUTH_SESSION`, `TENANT_MEMBERSHIP`, `MEMBERSHIP_LOCATION` |
| F2 appointment | GE-203 | `APPOINTMENT` |
| F3 customer/vehicle matching | GE-201, GE-202 | `CUSTOMER`, `CUSTOMER_CONTACT`, `VEHICLE`, `VEHICLE_CUSTOMER` |
| F4 capture | GE-204, GE-207 | `INTAKE_CAPTURE`, `MEDIA_ASSET` |
| F5 intake | GE-205, GE-207 | `SERVICE_VISIT`, `VISIT_HANDOVER`, `VISIT_MEDIA` |
| F6 visit list/detail | GE-206, GE-303 | `SERVICE_VISIT`, `AUDIT_EVENT` |
| F7 maintenance | GE-301, GE-306 | `TEMPLATE_REVISION`, `TEMPLATE_ITEM`, `SERVICE_OPERATION`, `OPERATION_CHECKLIST_ITEM` |
| F8 free operation | GE-307 | `SERVICE_OPERATION` |
| F9 media/parts | GE-302, GE-308, GE-309 | `MEDIA_ASSET`, `VISIT_MEDIA`, `OPERATION_PART` |
| F10 closure/cancel | GE-208 | `SERVICE_VISIT`, `VISIT_HANDOVER` |
| F11 histories | GE-202, GE-210 | `VEHICLE_CUSTOMER`, `SERVICE_VISIT`, `AUDIT_EVENT` |
| F12 amendment | GE-211 | guarded record update plus `AUDIT_EVENT` |
| F13 templates | GE-301 | `CHECKLIST_TEMPLATE`, `TEMPLATE_REVISION`, `TEMPLATE_ITEM` |
| F14 tenant administration | GE-103, GE-104 | membership, role, permission, location, and tenant tables |
| F15 audit | GE-010, GE-303, GE-304 | `AUDIT_EVENT` |
| F16 platform | GE-105, GE-106, GE-107 | `PLATFORM_ADMIN`, `PLATFORM_SESSION`, `PLATFORM_MFA_CHALLENGE`, `PLATFORM_AUTH_RATE_LIMIT`, `SUPPORT_SESSION`, `TENANT` |
| F17 trash/restore | GE-305, GE-309 | eligible rows' deletion metadata plus `AUDIT_EVENT` |

## API operation inventory

Each owning issue must add the HTTP method, final route, schemas, permission/location matrix, and error cases to OpenAPI. This inventory names required capabilities, not final wire shapes.

| Group | Required operations | Owning tasks |
| --- | --- | --- |
| Staff identity and context | sign in, password change, refresh, sign out, current user, tenant/location choices | GE-101, GE-102 |
| Tenant administration | users/memberships, roles and grants, locations, settings, permission catalog | GE-103, GE-104 |
| Customer and vehicle | customer/contact search and CRUD, vehicle search and pre-delivery changes, association history/change | GE-201, GE-202, GE-210 |
| Appointment | list/filter, detail, create, update, cancel, arrival conversion | GE-203, GE-205 |
| Visit and handover | intake/walk-in, list/filter/detail, pickup/close/cancel, linked transfer, history | GE-205, GE-206, GE-208–GE-210 |
| Capture and media | upload, confirmation, authorized preview/download, intake/operation links, void | GE-204, GE-207, GE-302, GE-308 |
| Template and work | template revisions/publish, maintenance/free operations, checklist item changes, parts | GE-301, GE-306–GE-308 |
| Audit and lifecycle | visit timeline, Admin audit filters/detail, amendment, trash list/detail/delete/restore | GE-303–GE-305, GE-211 |
| Platform | MFA session, tenant provisioning, support-session lifecycle and audited read | GE-105–GE-107 |

## Issue body template

Use this English Markdown structure when creating each child issue; fill it from the matching task rather than referring only to the backlog.

```md
## Context
GE-### — <task title>. Planning references: docs/PLAN.md, docs/FLOWS.md (F#), docs/ERD.md, docs/WORKFLOW.md, docs/TASKS.md.

## Scope and acceptance
- [ ] <copy every task subcheck, including DB/API/server/UI/test obligations>

## Dependencies
- GE-### / GitHub issue #... must be merged before this PR can merge.

## Validation
- Local commands and results: pending.
- Required device, database, container, and documentation checks: pending or not applicable with reason.

## Delivery
- Branch: pending.
- PR and CI/build evidence: pending.
- Manager review, develop merge, and issue closure: pending.
```

The manager updates this file when an issue changes stage. A checkbox is checked only after the stated acceptance is verified; the issue's closure follows the merged PR and final `develop` checks. Do not create a release or claim a pilot is complete from a passing prototype or local-only test.

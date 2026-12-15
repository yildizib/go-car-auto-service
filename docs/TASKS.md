# Go Electric V1 delivery tasks

Status: implementation in progress. This file tracks issue delivery against the [roadmap](PLAN.md#v1-delivery-roadmap). Closed issues passed their recorded historical gates. See the [historical ledger](TASKS-HISTORY.md) for earlier evidence.

The accepted product and delivery decisions live in [PLAN.md](PLAN.md), [FLOWS.md](FLOWS.md), [ERD.md](ERD.md), and [WORKFLOW.md](WORKFLOW.md). The [HTML prototype](../tools/go-electric-prototype/README.md) is a screen and state reference only. If a task exposes a decision conflict, reconcile the affected normative documents in the same review before implementing a new rule. V1 exclusions in the plan are not backlog items here.

The repository structure is `server/` for NestJS modules (domain, use cases/ports, HTTP and TypeORM adapters), `client/` for the Flutter source tree (`lib/core`, `lib/facade`, `lib/service`, `lib/ui_service`, `lib/ui` and separate service/platform entry points), `infra/` for local and VPS Docker configuration, `docs/` for detailed decisions and progress, and `tools/` for the design prototype. Foundation directories exist; individual product capabilities are tracked below. Dependencies point inward: UI calls only UI service; UI service calls service; service uses facade; facade uses core. Server domain/use-case code does not import NestJS HTTP or TypeORM adapters.

## Tracking and delivery rules

- An epic groups work; each numbered task is one child GitHub issue, one cohesive issue branch, and one PR. Acceptance subtasks remain within that issue. Keep the stable `GE-###` ID in the issue title and branch slug. Record issue, branch, PR, local gate and QA evidence, and blockers in its detail record. Do not mark a task closed until applicable local gates pass on the exact head and fetched current base, acceptance is recorded, its PR is confirmed merged into `develop`, and the issue is closed. Do not infer completion from the HTML prototype.
- Open child issues with English Markdown descriptions. Each issue must contain context and links to normative documents; scope and exclusions; dependencies; the subtasks and observable acceptance criteria below; local validation and evidence; and delivery links. Use `gh` CLI to create them after this backlog passes local documentation QA. Parent epics need no separate implementation branch or PR.
- Follow [WORKFLOW.md](WORKFLOW.md): create the issue first, then branch from current `develop` as `codex/feature/<slug>-<issue>` (or the applicable fix/chore prefix), one branch and PR per issue, commit subject `#<issue>: <imperative summary>`, and PR into `develop`. Reviewer and Architect, independent Tester, separate local CI executor, QA evidence review and PO acceptance precede PR creation. Record full head and fetched base SHAs and evidence; failed or missing applicable gates block the PR. Merge and issue closure require the user's authorization. Never bypass failing checks.
- Three agents may work at once only on ready issues with disjoint ownership. They start from the same merged `develop` baseline. Merge ready PRs in dependency order, one at a time; after each merge, rebase or update remaining branches on the new `develop` and rerun relevant checks. Shared manifests, root module registration, permission seed, migration ordering, CI configuration, and common API contracts have one integration owner at a time. Do not merge a domain write path before its tenant authorization, RLS, and audit coverage are verified.
- Track each task as `Planned`, `Ready`, `In progress`, `Local QA passed`, `Local CI`, `PR`, `Merged`, `Closed`, or `Blocked: <reason>`. Record test commands, results and PR links in its detail record. A blocked or unverified check stays visible; `Merged` and `Closed` are distinct stages.
- For every API subtask, publish the `/api/v1` OpenAPI operation with its HTTP method and route, request and response schema, decimal-string IDs, UTC timestamps, authorization and location rule, validation errors, `409` version conflict where applicable, and forbidden/not-found behavior. The resource/action inventory below is required work, not a frozen route spelling or wire schema.
- Every future server task must use TypeORM entities and transaction-bound repositories or QueryBuilder for ordinary data access. Every tenant query uses the same role-scoped QueryRunner transaction and EntityManager after context is set once; global managers/repositories are forbidden. PostgreSQL RLS remains mandatory. Each server PR runs architecture and relevant isolation, concurrency, rollback and pooled-context tests and updates the minimal parameterized SQL exception register in [SQL-EXCEPTIONS.md](SQL-EXCEPTIONS.md).
- For every tenant write, use the authenticated actor and server UTC clock, a transaction, optimistic version checks, composite tenant keys, RLS transaction context, and the single database audit mechanism. Reject client-supplied lifecycle actors/times. New table migrations must add applicable RLS, audit trigger, indexes, and rollback or forward-fix verification before the feature PR merges.

## Active execution order

**GE-027 — [#112](https://github.com/yildizib/go-car-auto-service/issues/112).** Android is the only active client target throughout these waves. This extends [GE-026](https://github.com/yildizib/go-car-auto-service/pull/111) to defer Windows and Linux alongside iOS, iPadOS and macOS until explicitly resumed. Apply the [current delivery checks](WORKFLOW.md) to existing issues. Keep shared source checks, Android compact and wide layouts, and all server gates.

Use the table for scheduling and the numbered entries below for issue dependencies and status. P0 covers the internal service journey and release gates; P1 completes the mandatory lifecycle and capture scope. Priority never overrides dependencies. Within a wave, start parallel work only after assigning disjoint files; serialize shared edits and merges per [integration rules](WORKFLOW.md#three-lane-integration).

| Wave | Main work | Parallel work | Completion check |
| --- | --- | --- | --- |
| 0 | GE-024 reconcile FIX-001, GE-303 and GE-306 | — | Accepted candidates match the three merges through `9f44f2192ba56a3dae44dd9c7948b8752532ae56`. |
| 1 | GE-110 staff home cleanup, then GE-307 free operations | GE-210 history | Complete M0, reuse GE-306 contracts and verify history against GE-303. |
| 2 | GE-308 parts and operation media | GE-210 integration; GE-204 OCR | Verify note-only and image-only operations; keep manual intake usable. |
| 3 | GE-208 pickup, closure and cancellation | GE-305 trash after GE-308; GE-204 device checks | Demonstrate M1 with GE-210. Verify closed visits reject ordinary edits. |
| 4 | GE-209 linked visits | GE-211 amendments after GE-208 and GE-210 | Preserve actual locations, closure time and amendment reasons. |
| 5 | GE-309 lifecycle integration after GE-305 | Recheck transfer and amendment interactions | Verify M2, then M3 with GE-204 evidence. |
| 6 | GE-401 security and data acceptance | Independent verification | Require GE-211, GE-309 and the additional GE-204 and GE-209 evidence. |
| 7 | GE-402 packages and devices | GE-403 infrastructure and restore | Both follow GE-401 and must pass for M4. |
| 8 | GE-404 pilot | — | Confirm GE-401 through GE-403 and pilot authorization before M5. |

For one implementer, follow GE-024 → GE-110 → GE-307 → GE-308 → GE-208 → GE-210 → GE-209 → GE-211 → GE-305 → GE-309 → GE-204 → GE-401 → GE-402 → local GE-403 → local GE-404 → GE-406 (including GE-405). GE-308 before GE-208 is a scheduling choice, not a new issue dependency.

## Parallel work plan and merge gates

The following wave table is historical planning context, not the active roadmap. Use the [canonical phase roadmap](PLAN.md#v1-delivery-roadmap) and current issue dependencies for planning.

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

**Priority:** Unranked. **Phase:** 0. **Mandatory:** V1. **Status:** Closed. **Issue:** [#1](https://github.com/yildizib/go-car-auto-service/issues/1). **Dependencies:** none. **Flows:** all. **Details:** [historical record](TASKS-HISTORY.md#ge-001--establish-the-repository-and-server-architecture).

### GE-002 — Establish the Flutter clients and screen architecture

**Priority:** Unranked. **Phase:** 0. **Mandatory:** V1. **Status:** Closed. **Issue:** [#2](https://github.com/yildizib/go-car-auto-service/issues/2). **Dependencies:** GE-001. **Flows:** F1–F17. **Details:** [historical record](TASKS-HISTORY.md#ge-002--establish-the-flutter-clients-and-screen-architecture).

### GE-003 — Establish migration conventions and identity schema

**Priority:** Unranked. **Phase:** 0. **Mandatory:** V1. **Status:** Closed. **Issue:** [#3](https://github.com/yildizib/go-car-auto-service/issues/3). **Dependencies:** GE-001. **Flows:** all. **Details:** [historical record](TASKS-HISTORY.md#ge-003--establish-migration-conventions-and-identity-schema).

### GE-004 — Migrate customer and vehicle records

**Priority:** Unranked. **Phase:** 0. **Mandatory:** V1. **Status:** Closed. **Issue:** [#4](https://github.com/yildizib/go-car-auto-service/issues/4). **Dependencies:** GE-003. **Flows:** F3, F11. **Details:** [historical record](TASKS-HISTORY.md#ge-004--migrate-customer-and-vehicle-records).

### GE-005 — Migrate appointments, visits, and handovers

**Priority:** Unranked. **Phase:** 0. **Mandatory:** V1. **Status:** Closed. **Issue:** [#5](https://github.com/yildizib/go-car-auto-service/issues/5). **Dependencies:** GE-004. **Flows:** F2, F5, F6, F10. **Details:** [historical record](TASKS-HISTORY.md#ge-005--migrate-appointments-visits-and-handovers).

### GE-006 — Migrate templates, service work, and media metadata

**Priority:** Unranked. **Phase:** 0. **Mandatory:** V1. **Status:** Closed. **Issue:** [#6](https://github.com/yildizib/go-car-auto-service/issues/6). **Dependencies:** GE-005. **Flows:** F4, F7–F9, F13. **Details:** [historical record](TASKS-HISTORY.md#ge-006--migrate-templates-service-work-and-media-metadata).

### GE-007 — Migrate the canonical audit event table

**Priority:** Unranked. **Phase:** 0. **Mandatory:** V1. **Status:** Closed. **Issue:** [#7](https://github.com/yildizib/go-car-auto-service/issues/7). **Dependencies:** GE-006. **Flows:** F6, F12, F15, F17. **Details:** [historical record](TASKS-HISTORY.md#ge-007--migrate-the-canonical-audit-event-table).

### GE-008 — Implement tenant transaction context and RLS

**Priority:** Unranked. **Phase:** 0. **Mandatory:** V1. **Status:** Closed. **Issue:** [#8](https://github.com/yildizib/go-car-auto-service/issues/8). **Dependencies:** GE-007. **Flows:** all tenant flows. **Details:** [historical record](TASKS-HISTORY.md#ge-008--implement-tenant-transaction-context-and-rls).

### GE-009 — Implement the permission catalog and protected grants

**Priority:** Unranked. **Phase:** 0. **Mandatory:** V1. **Status:** Closed. **Issue:** [#9](https://github.com/yildizib/go-car-auto-service/issues/9). **Dependencies:** GE-003, GE-008, GE-010. **Flows:** F1, F6, F14, F16, F17. **Details:** [historical record](TASKS-HISTORY.md#ge-009--implement-the-permission-catalog-and-protected-grants).

### GE-010 — Implement the canonical audit write path

**Priority:** Unranked. **Phase:** 0. **Mandatory:** V1. **Status:** Closed. **Issue:** [#10](https://github.com/yildizib/go-car-auto-service/issues/10). **Dependencies:** GE-007, GE-008. **Flows:** F6, F12, F15, F17 and every write flow. **Details:** [historical record](TASKS-HISTORY.md#ge-010--implement-the-canonical-audit-write-path).

### GE-011 — Define `/api/v1` contracts and shared client behavior

**Priority:** Unranked. **Phase:** 0. **Mandatory:** V1. **Status:** Closed. **Issue:** [#11](https://github.com/yildizib/go-car-auto-service/issues/11). **Dependencies:** GE-001, GE-002, GE-003, GE-008, GE-009. **Flows:** all. **Details:** [historical record](TASKS-HISTORY.md#ge-011--define-apiv1-contracts-and-shared-client-behavior).

### GE-012 — Establish CI and the three-agent integration gate

**Priority:** Unranked. **Phase:** 0. **Mandatory:** V1. **Status:** Closed. **Issue:** [#12](https://github.com/yildizib/go-car-auto-service/issues/12). **Dependencies:** GE-001–GE-011. **Flows:** all. **Details:** [historical record](TASKS-HISTORY.md#ge-012--establish-ci-and-the-three-agent-integration-gate).

### GE-013 — Establish role-scoped TypeORM transaction context

**Priority:** Unranked. **Phase:** 0. **Mandatory:** V1. **Status:** Closed. **Issue:** [#61](https://github.com/yildizib/go-car-auto-service/issues/61). **Dependencies:** GE-012, GE-101, GE-105, GE-302. **Flows:** all tenant flows. **Details:** [historical record](TASKS-HISTORY.md#ge-013--establish-role-scoped-typeorm-transaction-context).

### GE-014 — Map identity and security entities

**Priority:** Unranked. **Phase:** 0. **Mandatory:** V1. **Status:** Closed. **Issue:** [#62](https://github.com/yildizib/go-car-auto-service/issues/62). **Dependencies:** GE-013. **Flows:** F1, F14, F16. **Details:** [historical record](TASKS-HISTORY.md#ge-014--map-identity-and-security-entities).

### GE-016 — Map customer, vehicle, appointment and visit entities

**Priority:** Unranked. **Phase:** 0. **Mandatory:** V1. **Status:** Closed. **Issue:** [#65](https://github.com/yildizib/go-car-auto-service/issues/65). **Dependencies:** GE-013. **Flows:** F2–F6, F10–F12. **Details:** [historical record](TASKS-HISTORY.md#ge-016--map-customer-vehicle-appointment-and-visit-entities).

### GE-017 — Map work, media and audit entities

**Priority:** Unranked. **Phase:** 0. **Mandatory:** V1. **Status:** Closed. **Issue:** [#66](https://github.com/yildizib/go-car-auto-service/issues/66). **Dependencies:** GE-013. **Flows:** F4–F9, F11–F13, F15, F17. **Details:** [historical record](TASKS-HISTORY.md#ge-017--map-work-media-and-audit-entities).

### GE-018 — Convert staff-authentication persistence to scoped TypeORM

**Priority:** Unranked. **Phase:** 0. **Mandatory:** V1. **Status:** Closed. **Issue:** [#68](https://github.com/yildizib/go-car-auto-service/issues/68). **Dependencies:** GE-013, GE-014. **Flows:** F1. **Details:** [historical record](TASKS-HISTORY.md#ge-018--convert-staff-authentication-persistence-to-scoped-typeorm).

### GE-019 — Convert platform-authentication persistence to scoped TypeORM

**Priority:** Unranked. **Phase:** 0. **Mandatory:** V1. **Status:** Closed. **Issue:** [#69](https://github.com/yildizib/go-car-auto-service/issues/69). **Dependencies:** GE-013, GE-014. **Flows:** F16. **Details:** [historical record](TASKS-HISTORY.md#ge-019--convert-platform-authentication-persistence-to-scoped-typeorm).

### GE-020 — Convert tenant permission and media persistence to scoped TypeORM

**Priority:** Unranked. **Phase:** 0. **Mandatory:** V1. **Status:** Closed. **Issue:** [#70](https://github.com/yildizib/go-car-auto-service/issues/70). **Dependencies:** GE-013, GE-014, GE-017. **Flows:** F4, F5, F9, F14, F17. **Details:** [historical record](TASKS-HISTORY.md#ge-020--convert-tenant-permission-and-media-persistence-to-scoped-typeorm).

### GE-021 — Add a least-privilege audited support-read capability

**Priority:** Unranked. **Phase:** 0. **Mandatory:** V1. **Status:** Closed. **Issue:** [#72](https://github.com/yildizib/go-car-auto-service/issues/72). **Dependencies:** GE-013, GE-014, GE-105. **Flows:** F16, F15. **Details:** [historical record](TASKS-HISTORY.md#ge-021--add-a-least-privilege-audited-support-read-capability).

### GE-022 — Align audited support-read lock order

**Priority:** Unranked. **Phase:** 0. **Mandatory:** V1. **Status:** Closed. **Issue:** [#76](https://github.com/yildizib/go-car-auto-service/issues/76). **Dependencies:** GE-021. **Flows:** F16. **Details:** [historical record](TASKS-HISTORY.md#ge-022--align-audited-support-read-lock-order).

### GE-015 — Integrate scoped TypeORM adapters and remove legacy CRUD

**Priority:** Unranked. **Phase:** 0. **Mandatory:** V1. **Status:** Closed. **Issue:** [#63](https://github.com/yildizib/go-car-auto-service/issues/63). **Dependencies:** GE-013, GE-014, GE-016, GE-017, GE-018, GE-019, GE-020, GE-021, GE-022. **Flows:** all. **Details:** [historical record](TASKS-HISTORY.md#ge-015--integrate-scoped-typeorm-adapters-and-remove-legacy-crud).

### GE-023 — Reconcile implementation status documentation

**Priority:** Unranked. **Phase:** 0. **Mandatory:** V1. **Status:** Closed. **Issue:** [#78](https://github.com/yildizib/go-car-auto-service/issues/78). **Dependencies:** GE-019. **Flows:** all. **Details:** [historical record](TASKS-HISTORY.md#ge-023--reconcile-implementation-status-documentation).

### GE-024 — Reconcile accepted deliveries and sequence the V1 backlog

**Priority:** P0. **Phase:** 0. **Mandatory:** V1. **Status:** Closed. **Issue:** [#105](https://github.com/yildizib/go-car-auto-service/issues/105). **Dependencies:** FIX-001, GE-303, GE-306. **Flows:** all. **Details:** [PR #107](https://github.com/yildizib/go-car-auto-service/pull/107) merged at `8b45031fd70b13beb98e3747510b8fb41a061182`; [acceptance and CI](https://github.com/yildizib/go-car-auto-service/issues/105#issuecomment-7734546228).

### GE-025 — Ignore local BMad workspace directories

**Priority:** P0. **Phase:** 0. **Mandatory:** Tooling. **Status:** Closed. **Issue:** [#108](https://github.com/yildizib/go-car-auto-service/issues/108). **Dependencies:** GE-024. **Details:** [PR #109](https://github.com/yildizib/go-car-auto-service/pull/109) merged at `8800815e1b3f60279f47ba785bd599f38b56f897`; [acceptance and CI](https://github.com/yildizib/go-car-auto-service/issues/108#issuecomment-7734654323).

## Epic A — Identity, tenant administration, and platform access

### GE-101 — Deliver staff sign-in, sessions, and first-login password change

**Priority:** Unranked. **Phase:** A. **Mandatory:** V1. **Status:** Closed. **Issue:** [#13](https://github.com/yildizib/go-car-auto-service/issues/13). **Dependencies:** GE-012. **Flows:** F1. **Details:** [historical record](TASKS-HISTORY.md#ge-101--deliver-staff-sign-in-sessions-and-first-login-password-change).

### GE-102 — Deliver tenant and active-location selection

**Priority:** Unranked. **Phase:** A. **Mandatory:** V1. **Status:** Closed. **Issue:** [#14](https://github.com/yildizib/go-car-auto-service/issues/14). **Dependencies:** GE-101, GE-015. **Flows:** F1, F6. **Details:** [historical record](TASKS-HISTORY.md#ge-102--deliver-tenant-and-active-location-selection).

### GE-103 — Deliver tenant user administration

**Priority:** Unranked. **Phase:** A. **Mandatory:** V1. **Status:** Closed. **Issue:** [#15](https://github.com/yildizib/go-car-auto-service/issues/15). **Dependencies:** GE-101, GE-102. **Flows:** F14. **Details:** [historical record](TASKS-HISTORY.md#ge-103--deliver-tenant-user-administration).

### GE-104 — Deliver tenant role, location, and settings administration

**Priority:** Unranked. **Phase:** A. **Mandatory:** V1. **Status:** Closed. **Issue:** [#16](https://github.com/yildizib/go-car-auto-service/issues/16). **Dependencies:** GE-102, GE-103. **Flows:** F14. **Details:** [historical record](TASKS-HISTORY.md#ge-104--deliver-tenant-role-location-and-settings-administration).

### GE-105 — Deliver separate platform identity and MFA

**Priority:** Unranked. **Phase:** A. **Mandatory:** V1. **Status:** Closed. **Issue:** [#17](https://github.com/yildizib/go-car-auto-service/issues/17). **Dependencies:** GE-012. **Flows:** F16. **Details:** [historical record](TASKS-HISTORY.md#ge-105--deliver-separate-platform-identity-and-mfa).

### GE-106 — Deliver tenant provisioning and first Tenant Admin

**Priority:** Unranked. **Phase:** A. **Mandatory:** V1. **Status:** Closed. **Issue:** [#18](https://github.com/yildizib/go-car-auto-service/issues/18). **Dependencies:** GE-103, GE-104, GE-105. **Flows:** F16. **Details:** [historical record](TASKS-HISTORY.md#ge-106--deliver-tenant-provisioning-and-first-tenant-admin).

### GE-107 — Deliver reasoned, time-limited support reads

**Priority:** Unranked. **Phase:** A. **Mandatory:** V1. **Status:** Closed. **Issue:** [#19](https://github.com/yildizib/go-car-auto-service/issues/19). **Dependencies:** GE-105, GE-106, GE-010. **Flows:** F16, F15. **Details:** [historical record](TASKS-HISTORY.md#ge-107--deliver-reasoned-time-limited-support-reads).

### GE-108 — Complete shared client localization and accessibility

**Priority:** Unranked. **Phase:** A. **Mandatory:** V1. **Status:** Closed. **Issue:** [#20](https://github.com/yildizib/go-car-auto-service/issues/20). **Dependencies:** GE-102, GE-104, GE-105. **Flows:** F1–F17. **Details:** [historical record](TASKS-HISTORY.md#ge-108--complete-shared-client-localization-and-accessibility).

### GE-109 — Align the HTML prototype with accepted contracts

**Priority:** Unranked. **Phase:** A. **Mandatory:** V1. **Status:** Closed. **Issue:** [#21](https://github.com/yildizib/go-car-auto-service/issues/21). **Dependencies:** GE-104, GE-108. **Flows:** F1–F17. **Details:** [historical record](TASKS-HISTORY.md#ge-109--align-the-html-prototype-with-accepted-contracts).

### GE-110 — Replace staff home placeholders with working appointment navigation

**Priority:** P0. **Phase:** A. **Mandatory:** V1. **Status:** Closed. **Issue:** [#106](https://github.com/yildizib/go-car-auto-service/issues/106). **Dependencies:** GE-024, GE-203, GE-205. **Flows:** F1, F2, F5. **Details:** [PR #114](https://github.com/yildizib/go-car-auto-service/pull/114) delivered the permission-aware appointment shortcut and verified the appointment and walk-in paths. See the issue for Android and CI evidence.

## Epic B — Customer, appointment, and visit journey

### GE-201 — Deliver person and organization customer records

**Priority:** Unranked. **Phase:** B. **Mandatory:** V1. **Status:** Closed. **Issue:** [#22](https://github.com/yildizib/go-car-auto-service/issues/22). **Dependencies:** GE-102. **Flows:** F3, F11. **Details:** [historical record](TASKS-HISTORY.md#ge-201--deliver-person-and-organization-customer-records).

### GE-202 — Deliver vehicles and effective-dated customer association

**Priority:** Unranked. **Phase:** B. **Mandatory:** V1. **Status:** Closed. **Issue:** [#23](https://github.com/yildizib/go-car-auto-service/issues/23). **Dependencies:** GE-201. **Flows:** F3, F11. **Details:** [historical record](TASKS-HISTORY.md#ge-202--deliver-vehicles-and-effective-dated-customer-association).

### GE-203 — Deliver minimal appointments and UTC scheduling

**Priority:** Unranked. **Phase:** B. **Mandatory:** V1. **Status:** Closed. **Issue:** [#24](https://github.com/yildizib/go-car-auto-service/issues/24). **Dependencies:** GE-201, GE-202. **Flows:** F2. **Details:** [historical record](TASKS-HISTORY.md#ge-203--deliver-minimal-appointments-and-utc-scheduling).

### GE-204 — Deliver plate, VIN, and odometer capture

**Priority:** P1. **Phase:** B. **Mandatory:** V1. **Status:** In progress. **Issue:** [#28](https://github.com/yildizib/go-car-auto-service/issues/28). **Dependencies:** GE-202, GE-207. **Flows:** F4. **Details:** [plan](features/F-204-intake-capture/plan.md), [tasks](features/F-204-intake-capture/tasks.md), [delivery](features/F-204-intake-capture/teslim-kaydi.md).

Android OCR and private intake confirmation passed an emulator smoke test with a synthetic image. Physical Android camera acceptance moved to [GE-405 / #123](https://github.com/yildizib/go-car-auto-service/issues/123) after GE-404 and does not gate GE-204.

### GE-205 — Deliver appointment arrival and walk-in intake

**Priority:** Unranked. **Phase:** B. **Mandatory:** V1. **Status:** Closed. **Issue:** [#25](https://github.com/yildizib/go-car-auto-service/issues/25). **Dependencies:** GE-202, GE-203. **Flows:** F5. **Details:** [historical record](TASKS-HISTORY.md#ge-205--deliver-appointment-arrival-and-walk-in-intake).

### GE-206 — Deliver filtered visit list and detail

**Priority:** Unranked. **Phase:** B. **Mandatory:** V1. **Status:** Closed. **Issue:** [#29](https://github.com/yildizib/go-car-auto-service/issues/29). **Dependencies:** GE-205. **Flows:** F6. **Details:** [historical record](TASKS-HISTORY.md#ge-206--deliver-filtered-visit-list-and-detail).

### GE-207 — Deliver visit intake media and storage linkage

**Priority:** Unranked. **Phase:** B. **Mandatory:** V1. **Status:** Closed. **Issue:** [#27](https://github.com/yildizib/go-car-auto-service/issues/27). **Dependencies:** GE-205, GE-302. **Flows:** F4, F5, F6. **Details:** [historical record](TASKS-HISTORY.md#ge-207--deliver-visit-intake-media-and-storage-linkage); [PR #98](https://github.com/yildizib/go-car-auto-service/pull/98) reviewed head `bb9e5b3`, merged `0321491`; historical test and device limits retained in archive.

### GE-208 — Deliver pickup, close, and cancel

**Priority:** P0. **Phase:** B. **Mandatory:** V1. **Status:** Closed. **Issue:** [#33](https://github.com/yildizib/go-car-auto-service/issues/33). **Dependencies:** GE-206, GE-306, GE-307. **Flows:** F10. **Details:** [PR #117](https://github.com/yildizib/go-car-auto-service/pull/117) merged as `f09a28b` with Android 17 verification. [Delivery evidence](features/ge-208/teslim-kaydi.md).

### GE-209 — Deliver linked visits across locations

**Priority:** P1. **Phase:** B. **Mandatory:** V1. **Status:** In progress. **Issue:** [#34](https://github.com/yildizib/go-car-auto-service/issues/34). **Dependencies:** GE-208. **Flows:** F5, F6, F10, F11. **Details:** [plan](features/ge-209/plan.md), [tasks](features/ge-209/tasks.md), [delivery](features/ge-209/teslim-kaydi.md).

### GE-210 — Deliver customer, vehicle, and service history

**Priority:** P0. **Phase:** B. **Mandatory:** V1. **Status:** Closed. **Issue:** [#36](https://github.com/yildizib/go-car-auto-service/issues/36). **Dependencies:** GE-202, GE-206, GE-303. **Flows:** F11. **Details:** [delivery and Android M1 verification](features/ge-210/teslim-kaydi.md).

### GE-211 — Deliver reasoned locked-record amendments

**Priority:** P1. **Phase:** B. **Mandatory:** V1. **Status:** In progress. **Issue:** [#37](https://github.com/yildizib/go-car-auto-service/issues/37). **Dependencies:** GE-208, GE-210, GE-303. **Flows:** F12. **Details:** [plan](features/ge-211/plan.md), [tasks](features/ge-211/tasks.md), [delivery](features/ge-211/teslim-kaydi.md).

## Epic C — Templates, media, operations, and record history

### GE-301 — Deliver draft and published maintenance templates

**Priority:** Unranked. **Phase:** C. **Mandatory:** V1. **Status:** Closed. **Issue:** [#30](https://github.com/yildizib/go-car-auto-service/issues/30). **Dependencies:** GE-102. **Flows:** F13, F7. **Details:** [historical record](TASKS-HISTORY.md#ge-301--deliver-draft-and-published-maintenance-templates).

### GE-302 — Deliver the private media storage port

**Priority:** Unranked. **Phase:** C. **Mandatory:** V1. **Status:** Closed. **Issue:** [#26](https://github.com/yildizib/go-car-auto-service/issues/26). **Dependencies:** GE-012. **Flows:** F4, F5, F9. **Details:** [historical record](TASKS-HISTORY.md#ge-302--deliver-the-private-media-storage-port).

### GE-303 — Deliver permission-filtered audit timeline

**Priority:** Unranked. **Phase:** C. **Mandatory:** V1. **Status:** Closed. **Issue:** [#35](https://github.com/yildizib/go-car-auto-service/issues/35). **Dependencies:** GE-010, GE-206. **Flows:** F6, F11, F15. **Details:** [plan](features/ge-303/plan.md), [tasks](features/ge-303/tasks.md), [delivery](features/ge-303/teslim-kaydi.md).

### GE-304 — Deliver tenant Admin audit inspection

**Priority:** Unranked. **Phase:** C. **Mandatory:** V1. **Status:** Closed. **Issue:** [#38](https://github.com/yildizib/go-car-auto-service/issues/38). **Dependencies:** GE-010, GE-104. **Flows:** F15. **Details:** [historical record](TASKS-HISTORY.md#ge-304--deliver-tenant-admin-audit-inspection).

### GE-305 — Deliver tenant trash and restoration

**Priority:** P1. **Phase:** C. **Mandatory:** V1. **Status:** Closed. **Issue:** [#40](https://github.com/yildizib/go-car-auto-service/issues/40). **Dependencies:** GE-104, GE-203, GE-301, GE-306, GE-307, GE-308. **Flows:** F9, F13, F17. **Details:** [PR #121](https://github.com/yildizib/go-car-auto-service/pull/121), [fixed-candidate evidence](https://github.com/yildizib/go-car-auto-service/issues/40#issuecomment-7744186674), [delivery](features/ge-305/teslim-kaydi.md).

### GE-306 — Deliver maintenance operation and checklist

**Priority:** Unranked. **Phase:** C. **Mandatory:** V1. **Status:** Closed. **Issue:** [#31](https://github.com/yildizib/go-car-auto-service/issues/31). **Dependencies:** GE-206, GE-301. **Flows:** F7. **Details:** [plan](features/ge-306/plan.md), [tasks](features/ge-306/tasks.md), [delivery](features/ge-306/teslim-kaydi.md).

### GE-307 — Deliver free operations and open-visit updates

**Priority:** P0. **Phase:** C. **Mandatory:** V1. **Status:** Closed. **Issue:** [#32](https://github.com/yildizib/go-car-auto-service/issues/32). **Dependencies:** GE-206. **Flows:** F8. **Details:** [PR #115](https://github.com/yildizib/go-car-auto-service/pull/115) delivered note-only free operations. [Delivery evidence](features/ge-307/teslim-kaydi.md).

### GE-308 — Deliver replaced parts and operation media links

**Priority:** P0. **Phase:** C. **Mandatory:** V1. **Status:** Closed. **Issue:** [#39](https://github.com/yildizib/go-car-auto-service/issues/39). **Dependencies:** GE-207, GE-306, GE-307. **Flows:** F7, F8, F9. **Details:** [PR #116](https://github.com/yildizib/go-car-auto-service/pull/116) merged as `aeead14` with Android 17 verification. [Delivery evidence](features/ge-308/teslim-kaydi.md).

### GE-309 — Complete service-work actor, audit, and restore integration

**Priority:** P1. **Phase:** C. **Mandatory:** V1. **Status:** Closed. **Issue:** [#41](https://github.com/yildizib/go-car-auto-service/issues/41). **Dependencies:** GE-303, GE-305, GE-306, GE-307, GE-308. **Flows:** F7–F9, F15, F17. **Details:** [PR #122](https://github.com/yildizib/go-car-auto-service/pull/122), [fixed-candidate evidence](https://github.com/yildizib/go-car-auto-service/issues/41#issuecomment-7744821643), [delivery](features/ge-309/teslim-kaydi.md).

## Epic 4 — Integration, operations, and pilot readiness

### FIX-001 — Restore the server development dependency audit gate

**Priority:** Blocking. **Phase:** 4. **Mandatory:** V1 delivery gate. **Status:** Closed. **Issue:** [#101](https://github.com/yildizib/go-car-auto-service/issues/101). **Unblocks:** GE-204, GE-303, GE-306. **Details:** [plan](fixes/FIX-001-server-dev-dependency-audit/plan.md), [tasks](fixes/FIX-001-server-dev-dependency-audit/tasks.md), [delivery](fixes/FIX-001-server-dev-dependency-audit/teslim-kaydi.md).

### GE-401 — Run complete security and data acceptance suite

**Priority:** P0. **Phase:** 4. **Mandatory:** V1. **Status:** Planned. **Issue:** [#42](https://github.com/yildizib/go-car-auto-service/issues/42). **Dependencies:** GE-107, GE-211, GE-309. **Flows:** F1–F17. **Details:** [plan](features/ge-401/plan.md), [tasks](features/ge-401/tasks.md), [delivery](features/ge-401/teslim-kaydi.md).

### GE-402 — Package clients and validate end-to-end screens

**Priority:** P0. **Phase:** 4. **Mandatory:** V1. **Status:** Planned. **Issue:** [#43](https://github.com/yildizib/go-car-auto-service/issues/43). **Dependencies:** GE-108, GE-109, GE-401. **Flows:** F1–F17. **Details:** [plan](features/ge-402/plan.md), [tasks](features/ge-402/tasks.md), [delivery](features/ge-402/teslim-kaydi.md).

### GE-403 — Prepare VPS operations, backups, and restore

**Priority:** P0. **Phase:** 4. **Mandatory:** V1. **Status:** Planned. **Issue:** [#44](https://github.com/yildizib/go-car-auto-service/issues/44). **Dependencies:** GE-302, GE-401. **Flows:** all server-backed flows. **Details:** [plan](features/ge-403/plan.md), [tasks](features/ge-403/tasks.md), [delivery](features/ge-403/teslim-kaydi.md).

### GE-404 — Verify pilot and close the V1 implementation backlog

**Priority:** P0. **Phase:** 4. **Mandatory:** V1. **Status:** Planned. **Issue:** [#45](https://github.com/yildizib/go-car-auto-service/issues/45). **Dependencies:** GE-401, GE-402, GE-403. **Flows:** F1–F17. **Details:** [plan](features/ge-404/plan.md), [tasks](features/ge-404/tasks.md), [delivery](features/ge-404/teslim-kaydi.md).

### GE-405 — Validate vehicle intake on a physical Android device
**Status:** Planned. **Issue:** [#123](https://github.com/yildizib/go-car-auto-service/issues/123). **Order:** After GE-404. Verify real-camera capture, draft preservation, confirmation/correction, permission denial, and failed-read manual fallback.

### GE-406 — Final real-environment and physical-device acceptance

**Status:** Planned. **Issue:** [#127](https://github.com/yildizib/go-car-auto-service/issues/127). **Beads:** `ge-5nr`. **Order:** After local GE-403 and GE-404. Verify the actual VPS proxy and external media disk, approved off-site backup transfer, retention and recovery-key custody, and physical Android camera acceptance ([GE-405 / #123](https://github.com/yildizib/go-car-auto-service/issues/123)). Local Docker and emulator evidence does not satisfy this group.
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
- Candidate head, fetched base, independent review and local CI/build evidence: pending.
- Manager review, develop merge, and issue closure: pending.
```

The manager updates the index and details when an issue changes stage. A checkbox is checked only after the stated acceptance is verified; issue closure follows the accepted, locally validated and merged PR. Do not create a release or claim a pilot is complete from a passing prototype or automated checks alone.

# V1 delivery roadmap

This roadmap organizes the agreed [product plan](PLAN.md); the [task index](TASKS.md) is the canonical issue ledger. Historical delivery records and their limitations remain in [the archive](TASKS-HISTORY.md). Priorities are unranked until explicitly decided; mandatory means included in the V1 backlog, not independently accepted.

| Phase | Goal | Exit criteria | Task index |
| --- | --- | --- | --- |
| 0 — Shared foundation | Establish shared server, clients and data foundations. | Server, clients, migrations, authorization, audit, CI and scoped persistence are delivered with historical evidence. | [Foundation](TASKS.md#epic-0--shared-foundation) |
| A — Identity and administration | Provide staff and platform administration. | Staff sign-in and location context, tenant and platform administration, audited support and shared client baselines are delivered. | [Administration](TASKS.md#epic-a--identity-tenant-administration-and-platform-access) |
| B — Customer and visit journey | Support the journey from intake to history. | Intake through pickup and history is usable, including manual/camera capture, linked visits and reasoned amendments. | [Visit journey](TASKS.md#epic-b--customer-appointment-and-visit-journey) |
| C — Service work and record lifecycle | Deliver service operations and record management. | Templates, service operations, parts/media, audit projections, trash and restore work with actor and state guarantees. | [Service work](TASKS.md#epic-c--templates-media-operations-and-record-history) |
| 4 — Integration and pilot | Establish evidence for the V1 pilot. | Integrated security and data checks, client packages, device evidence and VPS backup/restore evidence support the one-tenant, one-location pilot. | [Integration and pilot](TASKS.md#epic-4--integration-operations-and-pilot-readiness) |

Phases B and C overlap. Start planning GE-204, GE-303 and GE-306; GE-306 owns the shared service-operation contract before GE-307 integrates. Serialize shared file edits and merges. GE-208 needs GE-306 and GE-307, and GE-210 needs GE-303. GE-401 final acceptance also requires GE-204 and GE-209 evidence without changing its issue-declared dependencies. GE-402 and GE-403 can follow GE-401 in parallel; GE-404 follows all three.

# GE-403 — Prepare VPS operations, backups, and restore

Planned work: [issue #44](https://github.com/yildizib/go-car-auto-service/issues/44); [ledger](../../TASKS.md#ge-403--prepare-vps-operations-backups-and-restore); [historical scope](../../TASKS-HISTORY.md#ge-403--prepare-vps-operations-backups-and-restore). No implementation or acceptance is implied.

## Scope and acceptance

- [ ] Build `infra/` VPS deployment configuration using a versioned API image and Docker Compose; validate non-root runtime, shared external HDD mount, health checks, synchronized server clocks, secret injection, and two stateless API instances.
- [ ] Configure encrypted off-site PostgreSQL and media backups, retention and restore runbook; perform and record a database-plus-media restore test.
- [ ] Document migration compatibility, rollback/forward-fix, incident checks, and observability without personal paths, usernames, or secrets in remote artifacts.
- [ ] Acceptance: restored data and media support the key tenant workflows and two-instance file access.

## Dependencies

GE-302, GE-401. Dependency PRs must merge before this work can merge. Flows: all server-backed flows. Follow [product plan](../../PLAN.md), [flows](../../FLOWS.md), [ERD](../../ERD.md), and [quality profile](../../quality-profile.md).

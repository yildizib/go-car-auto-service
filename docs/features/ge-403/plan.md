# GE-403 — Prepare VPS operations, backups, and restore

Planned work: [issue #44](https://github.com/yildizib/go-car-auto-service/issues/44); [ledger](../../TASKS.md#ge-403--prepare-vps-operations-backups-and-restore); [historical scope](../../TASKS-HISTORY.md#ge-403--prepare-vps-operations-backups-and-restore). No implementation or acceptance is implied.

## Scope and acceptance

Use disposable local Docker infrastructure for GE-403 acceptance. The actual VPS proxy, physical external media disk, off-site destination, production retention and recovery-key custody are acceptance checks in [GE-406 / #127](https://github.com/yildizib/go-car-auto-service/issues/127), after local GE-403 and GE-404.

- [x] Build `infra/` VPS deployment configuration using a versioned API image and Docker Compose; locally validate non-root runtime, a shared bind mount, health checks, UTC timestamps, secret injection and two stateless API instances.
- [x] Document encrypted PostgreSQL and media backup, retention and restore; simulate transfer to separate storage and perform a database-plus-media restore locally.
- [x] Document migration compatibility, rollback/forward-fix, incident checks, and observability without personal paths, usernames, or secrets in remote artifacts.
- [x] Verify the restored tenant service record and linked media through both API replicas.

## Dependencies

GE-302, GE-401. Dependency PRs must merge before this work can merge. Flows: all server-backed flows. Follow [product plan](../../PLAN.md), [flows](../../FLOWS.md), [ERD](../../ERD.md), and [quality profile](../../quality-profile.md).

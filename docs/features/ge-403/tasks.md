# GE-403 — delivery tasks

Issue-declared dependencies: GE-302, GE-401. This checklist records local acceptance; the real-environment checks are in GE-406.

| ID | Scope and observable acceptance | Depends on | Status |
| --- | --- | --- | --- |
| T1 | Build the versioned VPS Compose configuration; locally verify two healthy non-root API replicas, a shared bind mount, UTC timestamps and injected configuration. | GE-302, GE-401 | Verified locally |
| T2 | Document encrypted backup, retention and restore; simulate transfer to separate storage and restore PostgreSQL and media locally. Real-environment evidence belongs to [GE-406 / #127](https://github.com/yildizib/go-car-auto-service/issues/127). | GE-302, GE-401 | Verified locally |
| T3 | Document migration compatibility, rollback/forward-fix, incident checks, and observability without personal paths, usernames, or secrets in remote artifacts. | GE-302, GE-401 | Documented in [server development](../../DEVELOPMENT.md#migration-and-incident-checks) |
| T4 | Verify the restored tenant's service visit and linked media through both API replicas. | GE-302, GE-401 | Verified locally |

Validation and delivery evidence belong in [delivery record](teslim-kaydi.md); follow the current [quality profile](../../quality-profile.md).

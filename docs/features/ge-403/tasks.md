# GE-403 — delivery tasks

Issue-declared dependencies: GE-302, GE-401. All rows remain pending; coordinate shared files and contracts before parallel implementation.

| ID | Scope and observable acceptance | Depends on | Status |
| --- | --- | --- | --- |
| T1 | Build `infra/` VPS deployment configuration using a versioned API image and Docker Compose; validate non-root runtime, shared external HDD mount, health checks, synchronized server clocks, secret injection, and two stateless API instances. | GE-302, GE-401 | Pending |
| T2 | Configure encrypted off-site PostgreSQL and media backups, retention and restore runbook; perform and record a database-plus-media restore test. | GE-302, GE-401 | Pending |
| T3 | Document migration compatibility, rollback/forward-fix, incident checks, and observability without personal paths, usernames, or secrets in remote artifacts. | GE-302, GE-401 | Pending |
| T4 | Acceptance: restored data and media support the key tenant workflows and two-instance file access. | GE-302, GE-401 | Pending |

Validation and delivery evidence belong in [delivery record](teslim-kaydi.md); follow the current [quality profile](../../quality-profile.md).

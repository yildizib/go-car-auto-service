# GE-404 — Verify pilot and close the V1 implementation backlog

Planned work: [issue #45](https://github.com/yildizib/go-car-auto-service/issues/45); [ledger](../../TASKS.md#ge-404--verify-pilot-and-close-the-v1-implementation-backlog); [historical scope](../../TASKS-HISTORY.md#ge-404--verify-pilot-and-close-the-v1-implementation-backlog). No implementation or acceptance is implied.

## Scope and acceptance

Run the one-tenant, one-location pilot locally first. Checks requiring the actual VPS, production backup environment, or Android camera belong to [GE-406 / #127](https://github.com/yildizib/go-car-auto-service/issues/127) after local pilot delivery.

- [ ] Run the accepted one-tenant/one-location pilot without hard-coding those limits; verify core journey from appointment through history and separate platform administration.
- [ ] Recheck all issue/PR links, merged `develop` state, local CI evidence, open blockers, screen-flow matrix, API inventory, ERD coverage, and documentation consistency.
- Only after explicit resumption, record registered-device iOS/iPadOS distribution with build and device evidence. This deferred check does not block Android.
- [ ] Leave release branch, tag, production deployment, publication, and `main` merge for a separately authorized release decision.

## Dependencies

GE-401, GE-402, GE-403. Dependency PRs must merge before this work can merge. Flows: F1–F17. Follow [product plan](../../PLAN.md), [flows](../../FLOWS.md), [ERD](../../ERD.md), and [quality profile](../../quality-profile.md).

# Architecture

The [V1 product plan](../PLAN.md) defines the product boundaries. The Flutter service and platform clients share a codebase and ship as separate packages, with separate staff and platform authentication. UI widgets call UI services; UI services reach the API through the service, facade, and core layers.

The NestJS API is a modular monolith. HTTP adapters call use cases, which depend on domain rules and ports. TypeORM adapters persist tenant data through a role-scoped PostgreSQL transaction; row-level security enforces tenant isolation. Database triggers write business audit events in the same transaction as the change. A storage port mediates private media access. See the [data model](../ERD.md) and [API contract](../API-CONTRACT.md).

## Decisions

| ADR | Decision | Status |
| --- | --- | --- |
| 0001 | [Local CI and delivery evidence](adr/0001-local-ci-delivery.md) | Accepted (2026-12-12) |

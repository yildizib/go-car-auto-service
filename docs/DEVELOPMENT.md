# Server development

GE-001 establishes a server shell. Domain capabilities, authentication, tenant isolation, audit, and media storage are future work. Do not expose this shell as a production application.

Use Node.js 22.19.0 and npm 10.9.3, Docker Engine and Docker Compose v2. The lockfile pins dependencies. Run `npm ci`, `npm run format:check`, `npm run lint`, `npm test`, `npm run test:integration`, and `npm run build` in `server/`.

Copy `infra/.env.example` to `infra/.env`, set a URL-safe local database password (letters and digits), then run `docker compose --env-file infra/.env -f infra/compose.yml up --build` (or `docker-compose --env-file infra/.env -f infra/compose.yml up --build` with standalone Compose). Readiness is `GET /api/v1/health/ready`; liveness is `GET /api/v1/health/live`. Each request receives a server-generated `X-Request-Id`. The readiness check queries PostgreSQL and returns 503 on failure. No business or authentication endpoints exist yet.

The Compose migration service runs compiled TypeORM migrations once before API startup. Automatic schema synchronization and automatic per-instance migration execution are disabled. Add reviewed migrations under `server/src/adapters/persistence/migrations/`; coordinate a single migration job before deploying API instances and document rollback or forward-fix. Schema migrations and tenant security arrive in later issues. Instances keep no shared process state; the database is the shared dependency.

Domain rules belong in `server/src/domain`; application use cases depend on `ports`, and HTTP and persistence code belong under `adapters`. Future module ownership is identity for authentication and tenant membership; customer/vehicle for master records; appointment for scheduling; visit for intake and handovers; work for operations and templates; media for storage; audit for events and projections; and platform for separate platform administration. Each should follow this structure. Adapters must not become dependencies of domain or use-case code.

`infra/compose.vps.example.yml` is an example, not deployment automation. Supply a versioned image, database URL, and existing private shared media mount from the operator environment; provide a database and run the migration job once before scaling API instances, restrict network access, and establish encrypted off-site backups and tested restores before production. Media handling is not implemented. Never commit credentials or local environment files.

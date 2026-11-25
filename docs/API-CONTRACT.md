# API contract foundation

The server exposes OpenAPI JSON at `/api/v1/openapi.json`; the generated document describes only implemented operations. Currently these are the public liveness and readiness health checks. Each response carries a server-generated `X-Request-Id`; failure responses use `statusCode`, `message`, `requestId`, and `path`. Server errors do not expose internal details. Validation rejects unknown DTO fields; future mutation DTOs must never accept lifecycle actors or event times from clients.

The shared server scalar helpers validate positive PostgreSQL `bigint` IDs and versions as canonical decimal strings up to `9223372036854775807`; they never convert IDs through JavaScript `number`. Version comparison reports `409` for stale updates. The owning API issue must bind these helpers to each endpoint, document its precondition mechanism, and test concurrent writes. This foundation does not introduce a mandatory version header.

An appointment input must include seconds and an explicit `Z` or numeric offset; up to six fractional digits are preserved when converting to UTC. Calendar fields and offset are validated before conversion to a UTC instant. APIs return UTC ISO 8601 instants ending in `Z`; the client accepts up to six fractional digits and renders them in device-local time. The application server generates lifecycle and audit times; the appointment selection is not an event timestamp. Database timestamp adapters must preserve PostgreSQL microseconds instead of passing them through a millisecond-precision JavaScript Date. The Flutter core provides ID and timestamp helpers; the transport, facade, service, and UI service boundaries are prepared without implementing authentication or appointment APIs.

List operations should accept canonical decimal `limit` and `offset`, defaulting to 25 and 0, bounded by 100 and 1,000,000 respectively. Their owning issue must define supported filters and a stable ordering with a unique tie-breaker. The helpers validate pagination but no list endpoint exists yet. A `401`, `403`, or `409` uses the same error envelope. Tests use isolated test-only controllers to verify this and whitelist validation; they are not production routes.

The current and previous deployed client minor versions must remain supported within `/api/v1` during staggered updates. The current health contract is exercised without a required client-version header; full old-client compatibility requires actual versioned client artifacts and business operations and is not established by this foundation.

Future owning issues define and add OpenAPI operations for:

- Sessions, tenant memberships, active locations, roles, and permission grants.
- Customers, contacts, vehicles, associations, and appointments.
- Visits, handovers, templates, operations, checklists, parts, and media.
- Audit, timeline, trash, and the separate platform tenant/support path.

Each such issue must define methods, routes, schemas, permission and location rules, validation and conflict responses, and tests alongside implementation. No operation is implied to exist by this inventory.

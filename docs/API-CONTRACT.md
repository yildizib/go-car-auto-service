# API contract foundation

The server exposes OpenAPI JSON at `/api/v1/openapi.json`; the generated document describes only implemented operations. These include public liveness/readiness checks, staff session operations under `/api/v1/staff/sessions`, authenticated tenant and location choices and selection validation under `/api/v1/staff/context`, tenant user administration under `/api/v1/staff/users`, and separate platform challenge, MFA verify, refresh, current-admin and sign-out operations under `/api/v1/platform/auth`. Staff session writes return separate opaque access and refresh tokens; only hashes are stored. Staff access tokens expire after 15 minutes and refresh sessions after 12 hours. Platform access tokens expire after 15 minutes and refresh sessions after 8 hours. Refresh rotates both tokens. Initial staff password change is mandatory before tenant selection or business access. The staff current-session route reports the forced-change state; it does not establish tenant authorization. Platform bearer tokens cannot authorize tenant-user routes, and tenant-user tokens cannot authorize platform routes. Each response carries a server-generated `X-Request-Id`; failure responses use `statusCode`, `message`, `requestId`, and `path`. Server errors do not expose internal details. Validation rejects unknown DTO fields; mutation DTOs never accept lifecycle actors or event times from clients.

The staff context operations are `GET /api/v1/staff/context/tenants`, `GET /api/v1/staff/context/tenants/{tenantId}/locations`, and `POST /api/v1/staff/context/selection` with decimal-string `tenantId` and `locationId`. All require a valid staff access token after mandatory password change. Choice responses contain only the caller's active tenant memberships and active assigned locations. Selection returns tenant and location names/IDs, not an actor ID or a new authorization token. A malformed ID or unknown request field is `400`; missing or expired authentication is `401`; forced password change or an unavailable assignment is `403`. These routes send `Cache-Control: no-store`. The server does not persist a selected tenant/location in the session: the client keeps it in memory and revalidates it on resume and before protected navigation. A later business endpoint must resolve the token-derived actor and selected tenant/location again and use the guarded tenant transaction for each write. That transaction locks the active session, membership, location grant, tenant, and location while rechecking expiry and revocation before work executes; it does not accept actor, tenant, or location authority from a client body. No business endpoint is exposed by this context issue.

The shared server scalar helpers validate positive PostgreSQL `bigint` IDs and versions as canonical decimal strings up to `9223372036854775807`; they never convert IDs through JavaScript `number`. Version comparison reports `409` for stale updates. The owning API issue must bind these helpers to each endpoint, document its precondition mechanism, and test concurrent writes. This foundation does not introduce a mandatory version header.

An appointment input must include seconds and an explicit `Z` or numeric offset; up to six fractional digits are preserved when converting to UTC. Calendar fields and offset are validated before conversion to a UTC instant. APIs return UTC ISO 8601 instants ending in `Z`; the client accepts up to six fractional digits and renders them in device-local time. The application server generates lifecycle and audit times; the appointment selection is not an event timestamp. Database timestamp adapters must preserve PostgreSQL microseconds instead of passing them through a millisecond-precision JavaScript Date. The Flutter core provides ID and timestamp helpers; staff authentication and in-memory tenant/location selection run through facade, service, and UI service layers. Appointment APIs remain future work.

Paginated business list operations accept canonical decimal `limit` and `offset`, defaulting to 25 and 0, bounded by 100 and 1,000,000 respectively. Their owning issue must define supported filters and a stable ordering with a unique tie-breaker. A `401`, `403`, or `409` uses the same error envelope.

The current and previous deployed client minor versions must remain supported within `/api/v1` during staggered updates. The current health contract is exercised without a required client-version header; full old-client compatibility requires actual versioned client artifacts and business operations and is not established by this foundation.

Future owning issues define and add OpenAPI operations for:

- Tenant location, role, and permission administration; platform tenant provisioning and support sessions are separate from the implemented platform authentication path.
- Customers, contacts, vehicles, associations, and appointments.
- Visits, handovers, templates, operations, checklists, parts, and media.
- Audit, timeline, trash, and the separate platform tenant/support path.

Each such issue must define methods, routes, schemas, permission and location rules, validation and conflict responses, and tests alongside implementation. No operation is implied to exist by this inventory.

## Tenant user administration

The `/api/v1/staff/users` routes require a staff bearer token, `X-Tenant-Id` and `X-Location-Id` decimal-string headers, an active selection, and `user.manage`. All responses use `Cache-Control: no-store`. The directory is scoped to memberships in the selected tenant; it contains membership IDs, display names, status and versions, with active role and location grant IDs in detail responses. Password and token hashes are never returned.

| Method and path relative to `/api/v1/staff/users` | Operation |
| --- | --- |
| `GET /` | List memberships by ascending ID using `limit` and `offset`. |
| `GET /options` | List active role and location choices by ID and name. |
| `GET /{id}` | Read membership detail and assignments. |
| `POST /` | Create a new identity and membership from `login` and `displayName`; return its membership ID and generated temporary password. |
| `PATCH /{id}` | Update membership display name and active/inactive status. |
| `PUT /{id}/assignments/{kind}/{targetId}` | Grant or revoke a role or location assignment (`kind` is `role` or `location`). |
| `POST /{id}/credentials` | Issue a new temporary password to an eligible identity and revoke its existing sessions. |

Edits, assignments and credential resets require the current membership `version` in the request body. The server generates temporary passwords valid for 24 hours; their plaintext is returned only in the creation or reset response and the first sign-in requires a password change. Creation only provisions new identities: an unavailable global login returns a generic conflict, without disclosing its owner or tenant. Enrollment of an existing identity into another tenant is outside this flow, and resetting credentials for an identity with another tenant membership is rejected. Membership status changes are tenant-scoped. Last-admin protection and grant audit history remain enforced by the database. Stale versions, unavailable credentials and last-admin violations return `409`.

Platform authentication uses separate `/api/v1/platform/auth` challenge, verify, refresh, me and sign-out operations. Access and refresh credentials are separate; only access credentials are bearer credentials. Credential endpoints may return 429 for rate limiting or 503 when the limiter is unavailable. See [platform authentication](PLATFORM-AUTH.md) and OpenAPI for the wire contract.

# Private media storage boundary

Status: internal service, PostgreSQL catalog, restricted reconciliation worker,
and private filesystem adapter. No upload or download HTTP
route or authenticated transport is exposed by this issue's isolated code.
The owning API issues must bind authenticated tenant, actor, permission,
location, and object state on the server; a client-supplied tenant or actor ID
is never an authorization source. Platform and tenant access remain separate.

The `MediaStorage` port uses random 256-bit opaque internal keys. The initial
filesystem implementation requires `MEDIA_ROOT` to name an existing absolute
private shared mount with no world permissions. API instances sharing it must
use a compatible runtime UID: object files are mode `0600`. Keys, host paths,
raw database errors, and mount configuration never belong in API responses or
logs. Two separate non-root server containers were verified against one private
mounted directory, with the second reading a file written by the first. The
port is the seam for a later S3-compatible adapter; no S3 adapter is
implemented here. Storage operators must provide encrypted off-site backup and
test restoration of media alongside the database before production.

## Application and future HTTP contract

The application boundary supports JPEG and PNG with a 10 MiB compressed limit,
a 16-million-pixel decoded limit, at most four channels and one frame. It checks
the detected format against the declared MIME, fully decodes with warnings treated
as errors, and stores SHA-256 metadata. This is not malware scanning. The future upload endpoint must enforce the
10 MiB byte limit while streaming, before buffering in application memory,
and authenticate and authorize the target context before accepting content.
Successful creation returns an opaque decimal-string media ID, MIME type, byte
size, and lowercase SHA-256 digest; never the internal storage key. Future
owning APIs must define route/method, input encoding, duplicate/idempotency,
OpenAPI schemas and 401/403/404/413/415/503 behavior against the agreed API
contract. Client input must not set actor, tenant, lifecycle time or storage key.

A download resolves metadata within the authenticated tenant, checks access to
the actual resource and location, and verifies size and digest before returning
bytes. Future HTTP adapters must set the stored content type and byte length,
use a private no-store cache policy and `X-Content-Type-Options: nosniff`, and
never expose raw storage exceptions. Authenticated policy determines whether a
missing or forbidden record is returned as 404 or 403. Corrupt or unavailable
storage is an operational failure; do not return its bytes.

## Commit outcomes and reconciliation

The mandatory `MediaCatalog` integration owns an authoritative transaction and
a key-scoped cross-instance lock. `createWithFile` acquires that lock, invokes
the file-write callback, inserts the audited metadata under trusted actor/time
context, commits, and only then returns the committed ID. A confirmed rollback
allows immediate cleanup. A lost/ambiguous commit response retains the object:
deleting it could destroy committed data. The catalog implementation must never
label an uncertain commit as rolled back. File and directory fsync complete
before a metadata commit is reported.

A separately authorized worker may reconcile objects older than 24 hours. It
must acquire the same cross-instance lock and perform an authoritative
cross-tenant reference check in the locked transaction before deletion. A
missing database, failed check, or uncertain lock leaves the object in place.
The filesystem rechecks age while the lock is held; object keys are never
reused. The PostgreSQL catalog uses the trusted tenant transaction and checks `media.add`
under the tenant permission lock before taking the per-key lock. The restricted
worker uses a separate nonowner, non-BYPASSRLS database role and a narrow
security-definer reference predicate; it cannot query `media_asset` directly.
The caller must supply authenticated tenant, actor, request and active location
context. Provisioning requires `MEDIA_WORKER_DB_PASSWORD` to differ from the
owner, tenant, staff authentication, and platform authentication passwords.
Supply the actual `TENANT_DB_PASSWORD`, `STAFF_AUTH_DB_PASSWORD`, and
`PLATFORM_AUTH_DB_PASSWORD` to the migration job; missing values fail closed.
After provisioning the dedicated worker role, an operator can run
`npm run media:reconcile` with `MEDIA_WORKER_DATABASE_URL` and `MEDIA_ROOT`;
the command verifies worker-role access and the reference function before scanning,
even when no objects are old enough to reconcile. It emits counts only and
fails if the connection, role or any candidate check fails.
The local Docker stack provisions a private shared volume and the dedicated
worker role; after the API stack starts, run the maintenance profile with
`docker compose --env-file infra/.env -f infra/compose.yml --profile maintenance run --rm reconcile`
(or the standalone `docker-compose` equivalent). This command does not rerun
the migration job. The VPS example mounts the same operator-provided private
directory into API and worker containers; its host permissions must allow the
non-root runtime user to read and write before starting either service.
Schedule this restricted command separately from the API once the deployment
mount and backup operations are in place. HTTP/auth integration remains future
work. The fixture catalog in unit tests is not a production persistence backend.

The reverse case—a committed metadata row whose file is missing—is detected by
the download path; restoration or repair needs an operator workflow and must
not silently delete the metadata or audit history. Reconciliation and backup
policies must be tested under concurrent instances, transaction failure and
ambiguous commit outcomes before use in production.

# Private media storage boundary

The private media foundation provides an internal service, PostgreSQL catalog,
restricted reconciliation worker, and private filesystem adapter. GE-207
defines authenticated intake-media routes on visits. The server binds
authenticated tenant, actor, permission, location, and object state; a
client-supplied tenant or actor ID is never an authorization source. Platform
and tenant access remain separate.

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

## Application and visit-media HTTP contract

The application boundary supports JPEG and PNG with a 10 MiB compressed limit,
a 16-million-pixel decoded limit, at most four channels and one frame. It checks
the detected format against the declared MIME, fully decodes with warnings treated
as errors, and stores SHA-256 metadata. This is not malware scanning. The upload endpoint must enforce the
10 MiB byte limit while streaming, before buffering in application memory,
and authenticate and authorize the target context before accepting content.
`POST /api/v1/visits/{visitId}/media` accepts raw JPEG or PNG bytes and a
canonical UUID in `Idempotency-Key`. Creation requires `visit.read` and
`media.add`, an open visit, and selection of its actual assigned location.
The asset and intake link commit atomically. The returned representation has
separate decimal-string link and asset IDs, visit ID, version, MIME type,
integer `sizeBytes`, lowercase SHA-256 digest, and UTC creation instant.
Identical replays return the existing link; mismatched or deleted links
conflict. The nullable upload key introduced by migration
`1800000000022-VisitMediaUploadKey.ts` is unique per tenant and visit,
including previously soft-deleted links. Existing links without an upload key
remain compatible. Client input must not set actor, tenant, lifecycle time or
storage key.

The list and content routes (`GET /api/v1/visits/{visitId}/media` and
`GET /api/v1/visits/{visitId}/media/{linkId}/content`) require `visit.read`
with verified active staff context. A download resolves metadata within the
authenticated tenant, checks the link to the visit, and verifies size and
digest before returning bytes. HTTP adapters must set the stored content type and byte length,
use a private no-store cache policy and `X-Content-Type-Options: nosniff`, and
never expose raw storage exceptions. Authenticated policy determines whether a
missing or forbidden record is returned as 404 or 403. Corrupt or unavailable
storage is an operational failure; do not return its bytes.

The intake client previews and removes up to three local images with a combined
10 MiB temporary selection limit before creating the visit.
After a verified visit response, each image is uploaded independently. A failed
attachment can be retried explicitly with the same upload key and bytes, without
replaying visit creation. The gallery requests metadata first and retains at
most one explicitly viewed original at a time, outside Flutter's shared image
cache. A context change or relevant permission loss clears temporary client
attachment state. OCR provenance and operation attachments belong to separate
issues.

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
mount and backup operations are in place. The fixture catalog in unit tests is
not a production persistence backend.

The reverse case—a committed metadata row whose file is missing—is detected by
the download path; restoration or repair needs an operator workflow and must
not silently delete the metadata or audit history. Reconciliation and backup
policies must be tested under concurrent instances, transaction failure and
ambiguous commit outcomes before use in production.

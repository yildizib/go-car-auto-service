# GE-403 — delivery record

[Issue #44](https://github.com/yildizib/go-car-auto-service/issues/44) | [Plan](plan.md) | [Tasks](tasks.md) | [Historical ledger](../../TASKS-HISTORY.md#ge-403--prepare-vps-operations-backups-and-restore)

## Local two-instance media verification

Baseline: merged `develop` at `02ae2987a1972d2ddda82cc2b7c004201958be72`. No delivery candidate has been fixed.

- The VPS Compose example binds the same existing `MEDIA_MOUNT` at `/var/lib/go-electric/media` for API instances and the reconciliation job. `create_host_path: false` requires the operator to provide the directory. The example's fixed `127.0.0.1:3000:3000` publication prevents two API replicas from binding the port simultaneously. The local verification used a temporary override to omit port publication and add disposable PostgreSQL; the tracked example did not change.
- Docker Engine 29.5.2 and Compose 5.8.1: `docker-compose config -q` and `docker-compose up -d --wait --scale api=2` passed with that override. Both API containers were healthy, ran as UID 1000, and had read-only root filesystems. The production filesystem adapter wrote from each replica and read the exact bytes from the other through the shared host bind mount. SHA-256: `1b75323a26ed8eec3f84746e7bbf47a8862874791c9d0d0eb1f0202ce806d104` (1 → 2), `955ce462cb32d6ebabc5fb28d4284f3e7165380a12fce9259d091797461b6dd5` (2 → 1).
- Node 22.19.0 and disposable PostgreSQL 16.10: `npm run build` and `npm run test:integration -- --runTestsByPath test/runtime-bootstrap.integration.ts -t 'serves staff appointment intake, visit detail and shared private media'` passed (**1 targeted test; 13 outside the filter**). The test uploaded a PNG over authenticated HTTP to the first NestJS instance (`201`), then listed and downloaded it through the second (`200` each), with identical bytes and `Cache-Control: private, no-store`.
- This verifies shared media locally. VPS proxy routing, the external HDD, and encrypted off-site backup and database-plus-media restore remain open.

## VPS Compose replica routing

The VPS example in the GE-403 checkout now exposes port `3000` on the Docker network without publishing a host port. The disposable Compose override supplied PostgreSQL only and did not edit the API ports. `docker-compose config -q` and `docker-compose up -d --wait --scale api=2` passed. A companion container resolved two `api` addresses and received HTTP `200` from both readiness endpoints; both API containers had zero host port bindings. This demonstrates the Docker network path for a reverse proxy; the VPS proxy itself was not deployed or exercised.

## Encrypted PostgreSQL and media restore drill

With both API replicas stopped, the local drill bundled a PostgreSQL 16.10 `pg_dump -Fc` and the private media archive in one AES-256-GCM backup. The encrypted bundle was 563,696 bytes; decryption rejected a one-byte modification before releasing plaintext. The drill restored the database with `pg_restore --exit-on-error` into an empty database on the disposable cluster, which retained its provisioned roles, and extracted the media into a new private bind mount.

The restored `media_asset` row matched the fixture tenant, storage key, size and hash. Two newly created API replicas became ready against the restored database and both read the **68-byte** PNG through the production storage adapter; its SHA-256 matched the restored catalog (`958d3ca79c135cbe0bb370bfc3ce9e781b670d38d5708f142c52207635fdd4c0`). This drill verified local recovery of the catalog and file together. The subsequent authenticated workflow is recorded below.

## Authenticated tenant workflow after restore — 2026-12-16

Before backup, a fixture Tenant Admin signed in through the staff API (`200`), opened a service record through intake (`201`), and uploaded a PNG linked to that visit (`201`). The drill backed up PostgreSQL 16.10 and the media directory together in an authenticated AES-256-GCM archive. A modified archive was rejected. `pg_restore --exit-on-error` restored the database into an empty database on the disposable cluster, and the media was extracted to a separate bind mount.

After restore, the same staff user signed in again and used the restored tenant and location. Each of the two new API replicas independently returned `200` for the original visit detail, media gallery and PNG content. The visit retained its open status, customer, vehicle, complaint and odometer (`45201`). The gallery retained the original visit-to-media association. The 95-byte response from each replica matched the original upload and the restored catalog, with SHA-256 `08c239f7d98128f4d5e16cfeb2552d8d30f9c1d83406823b42cc5076bdecae47`, `Content-Type: image/png`, and `Cache-Control: private, no-store`. The drill removed its temporary containers, network, database and media directories.

The restored tenant workflow passed locally.

## Separate backup destination, retention and key isolation — 2026-12-16

The drill transferred the AES-256-GCM bundle to a separate Docker volume without transferring the recovery key. It deleted the source ciphertext and retrieved the retained copy from that destination. The round-trip ciphertext matched SHA-256 `a54a175aef04cc545d769d4a138265f7bb550e23f53968f5ef4e102c655808b1`. A simulated one-day retention cutoff deleted an intentionally expired copy and preserved the current copy. A wrong key and a modified ciphertext both failed before releasing plaintext.

Recovery of the retrieved backup passed: each replica returned `200` for the restored visit, gallery and PNG, and both PNG hashes matched the original 95-byte upload. The temporary backup volume was removed. The cutoff was a test input, not a production retention decision. Actual VPS proxy, physical HDD, live off-site transfer and retention, and recovery-key custody are grouped in [GE-406 / #127](https://github.com/yildizib/go-car-auto-service/issues/127) after local GE-403 and GE-404.

## Fixed candidate and delivery gates

The clean candidate checkout passed `docker-compose config -q` and startup with two API replicas and a disposable PostgreSQL 16.10 database. Both replicas reported HTTP readiness `200` with `Date: Tue, 15 Dec 2026 21:10:02 GMT`; the database clock was UTC+00:00 and both HTTP clocks agreed with it within ten seconds. Both replicas ran as UID 1000 with read-only roots, shared one writable private bind mount, and published zero host ports. Injected runtime database configuration and keys matched the supplied fixture values without printing them; the API did not receive migration or database-owner credentials.

The `server` and `client` trees and tested VPS Compose blob are unchanged by the final documentation update. The previous backup and restored HTTP evidence applies to this candidate without repeating the drill. The fixed head, fetched base, sequential review and CI results, QA assessment, and merge evidence are recorded with [issue #44](https://github.com/yildizib/go-car-auto-service/issues/44) and its PR. The production environment remains a separate gate in GE-406.

Before PR: record full head and fetched base SHAs, independent Reviewer and Tester evidence, applicable local CI executor commands/results, QA evidence assessment and PO acceptance. Failed or missing applicable gates block the PR; revalidate if head or base changes. See [Workflow](../../WORKFLOW.md).

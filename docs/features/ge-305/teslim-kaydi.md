# GE-305 — delivery record

[Issue #40](https://github.com/yildizib/go-car-auto-service/issues/40) | [Plan](plan.md) | [Tasks](tasks.md) | [Historical ledger](../../TASKS-HISTORY.md#ge-305--deliver-tenant-trash-and-restoration)

### Operation-part trash

On base `cff466ffb698847708f22889738e73a502eb3c33`, the [operation-part API](../../API-CONTRACT.md#operation-part-trash) lists and inspects voided parts at the selected location and restores them with a current version and an eligible parent. The existing void endpoint supplies the audited deletion.

- `npm run build`, `npm run format:check`, `npm run lint`, and `npm test` passed: 169 unit tests, 95.50% domain/use-case line coverage, 89.47% branch coverage.
- `npm run test:integration -- --verbose` on disposable PostgreSQL 16.10 passed: 293 tests across 48 suites. The restricted-role HTTP scenario covered authentication, permission gates, second tenant/location isolation, version conflicts, ineligible visit state, audit rollback and concurrent restore (one `200` and one `409`). The successful restore wrote one audit event with the correct actor, visit, location and request ID. The fixture database was removed.
- Documentation tests, link validation and Mermaid checks passed.

### Draft template revision trash

The [draft template revision API](../../API-CONTRACT.md#draft-template-revision-trash) reuses audited draft deletion. Restore requires `template.manage`, `trash.read`, and `trash.restore`, and rechecks the draft version, parent template and active revision number in the write transaction. It preserves draft items and numbering.

- PostgreSQL 16.10 restricted-role HTTP tests covered authentication, tenant and selection boundaries, permissions, stale version, occupied revision number, deleted parent template, and rejection of published revisions. Two concurrent requests returned `200` and `409`; PostgreSQL recorded exactly one restore with the winning request ID and actor.
- The full integration run passed 294 tests in 48 suites and removed its disposable database. Build, formatting, lint, 169 server unit tests, and documentation checks passed.

### Operation media link trash

The [operation media link API](../../API-CONTRACT.md#operation-media-link-trash) reuses the audited void flow and restores the same link without writing a storage file. Reads and restore use the selected tenant and location; mutation rechecks permission, version, visit state, active operation and image, and replacement-link conflicts inside the guarded visit transaction.

- Restricted PostgreSQL 16.10 HTTP tests covered authentication, entity and trash permissions, tenant/location restrictions, rejection of intake links, stale versions, a replacement link, and a canceled visit. Concurrent requests returned `200` and `409`. The restored link served the original bytes; the storage file list was unchanged. PostgreSQL verified one restore audit event and its actor, request, location, visit and deletion fields.
- The full integration run passed 294 tests in 48 suites. Build, formatting, lint, 169 server unit tests and documentation checks passed.

### Operation trash

The [operation API](../../API-CONTRACT.md#operation-trash) voids and restores operations at the open visit's selected location using the current version. Trash reads and restore require the entity and trash permissions. Soft deletion leaves checklist snapshots, parts and media links intact. A free operation without a note or active image stays in trash.

- Restricted PostgreSQL 16.10 tests verified HTTP authorization, tenant/location isolation, input validation, stale and canceled-visit conflicts, and two concurrent restores returning `200` and `409`. PostgreSQL recorded one matching `delete` and one matching `restore` event with actor, request, location and visit. Restoring revealed the unchanged part again, and the maintenance checklist snapshots were identical after restore.
- The unchanged full integration rerun passed 296 tests in 48 suites after socket resets in two media tests. An earlier targeted attempt returned an unexpected `401` in an existing read; the unchanged targeted retry passed. Server build, formatting, lint, 169 unit tests and documentation checks passed.

### Customer trash

The [customer trash API](../../API-CONTRACT.md#customer-trash) provides versioned delete, list, detail and restore for a valid tenant/location selection. Current vehicle associations, scheduled appointments and open visits block deletion across the tenant. Restore rechecks the primary-contact requirement for organizations. Contacts and historical references are preserved, and trash responses exclude national and tax IDs.

- Restricted PostgreSQL 16.10 HTTP tests verified the permission and tenant boundaries, active references at another location, historical references, stale versions, missing primary contact, redaction, and one `200` and one `409` on concurrent restore. PostgreSQL recorded exactly one `delete` and one `restore` for the successful lifecycle, with the correct actor, request and deletion fields.
- The full integration run passed 298 tests in 48 suites. The final verified repository accessor was rechecked by the customer PostgreSQL suite (5 tests) and the unit suite (170 tests in 39 suites), including the ORM boundary check. Build, formatting, lint and documentation checks passed.

### Vehicle trash

The [vehicle trash API](../../API-CONTRACT.md#vehicle-trash) adds versioned deletion and restore and tenant-wide trash list/detail for a valid location selection. Delivered vehicles and vehicles with active service references cannot be deleted. Restore checks the retained customer association and reuses the database's tenant-scoped normalized VIN constraint. Associations and visit history are preserved.

- Restricted PostgreSQL 16.10 HTTP tests covered entity/trash permissions, tenant and location selection, stale versions, delivery lock, open visits and scheduled appointments at another location, a deleted current customer, and a reused normalized VIN. The VIN conflict returned `409`, preserved the deleted row and did not write an audit event. Concurrent restores returned `200` and `409`; the successful lifecycle wrote one `delete` and one `restore` event.
- The full integration run passed 299 tests in 48 suites and removed the disposable database. The production build, formatting, lint, 171 unit tests in 39 suites and documentation checks passed.

### Appointment trash

The [appointment trash API](../../API-CONTRACT.md#appointment-trash) adds versioned deletion and restore at the selected location plus list and detail. Only scheduled, unconverted appointments can be deleted. Restore requires the linked customer and vehicle, when present, to remain available. The lifecycle update preserves the same schedule to UTC microsecond precision, location and links.

- Restricted PostgreSQL 16.10 HTTP tests verified entity/trash permissions, tenant and location isolation, rejection of canceled and converted appointments, invalid/stale versions, missing customer and vehicle references, and one `200` and one `409` under concurrent restore. PostgreSQL verified one matching `delete` and one `restore` event, with actor, location, request and deletion metadata.
- The full run passed 300 PostgreSQL integration tests in 48 suites. Production build, formatting, lint, 172 unit tests in 39 suites and documentation checks passed.

### Nonprotected role trash

The [role trash API](../../API-CONTRACT.md#role-trash) supports versioned deletion and restore for nonprotected, unassigned roles. List and detail are tenant-wide with a valid selected location.

- All 15 targeted restricted PostgreSQL 16.10 staff-context tests passed. They verified permission gates, tenant isolation, protected role and sole administrator preservation, rejection of nonrevoked assignments, stale versions, and a name conflict without an audit write. Concurrent restoration returned one `200` and one `409`; the winning request wrote one restore event. The role kept its permission grant and its revoked assignment history.
- Production build, formatting, lint and 172 unit tests in 39 suites passed.
- The first full integration run passed 300 of 301 tests; a staff-auth HTTP test reported `socket hang up`. A fresh-database rerun with unchanged server code passed all 301 tests in 48 suites and removed the disposable database.

### Android trash

The staff home links to trash when the selected context has `trash.read` and at least one matching entity permission set. The screen filters and pages by record type, fetches fresh detail before restore, shows deletion actor and applicable location, and formats UTC deletion time in the device's locale and time zone. A `409` clears the detail and requires a fresh read. Selection changes discard in-flight results from the previous context.

- Flutter formatting, layer boundaries, static analysis and all 278 tests passed. The transport test checks all eight scoped list, detail and versioned restore paths; controller tests cover stale restore rejection and late responses after a location change.
- The Android debug APK built successfully. The Android 17 Pixel 10a emulator exercised roles against the real HTTP API and disposable PostgreSQL 16.10. One restore returned `200` and disappeared from trash; the conflicting name returned `409`, removed the restore action until reload and left the row in trash. PostgreSQL recorded exactly one restore event for the successful role. The disposable database was removed. These were emulator checks; no physical device was used.

### Delivery

[PR #121](https://github.com/yildizib/go-car-auto-service/pull/121) merged into `develop` at `b736c5ceb6ddeed0907208dc35cf5078c1e72a4e`. GitHub #40 and Beads `ge-305` closed.

The merge has the verified base `cff466ffb698847708f22889738e73a502eb3c33` and candidate `6a0a2d3b49e1f19a53ca7a7fc9232f6f24b8a204` as parents and the candidate's exact tree. The [clean-checkout delivery evidence](https://github.com/yildizib/go-car-auto-service/issues/40#issuecomment-7744186674) records the sequential OpenCode Reviewer, Tester, CI and QA passes, 301 PostgreSQL integration tests, 172 server unit tests, 278 Flutter tests, the Android APK, Docker image and documentation checks.

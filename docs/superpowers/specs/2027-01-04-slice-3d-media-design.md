# Slice 3d — Visit and operation photos: design

Status: draft for user approval (issue #12). Parent spec: [PWA platform design](2026-12-29-pwa-platform-design.md) §11, slice 3. Slice 3 is delivered in parts: 3a templates, 3b operations, 3c closure and parity (all merged), **3d media (this document)**, 3e amendments and audit view.

## Intent

Let staff attach photos to an open visit, either to the visit in general ("vehicle intake") or to one operation, from a phone camera or a file picker. Photos are stored privately on the bind-mounted media disk behind a storage port, and are only served through the authenticated API.

## Goals

- Upload one image per request (multipart). The server validates type, size and content, computes `sha256`, stores the bytes through `StoragePort`, and creates a `media_asset` plus a `visit_media` link in one transaction.
- Link a photo to the visit, or to one non-voided operation of that visit (`visit_media.operation_id`).
- Read a photo (and a thumbnail-sized or original file) through an authenticated, tenant-scoped, location-aware route. No public or guessable URLs.
- Void a link while the visit is open (`media.void_open`). The asset and bytes are kept; the voided photo disappears from the lists and stays in history.
- The "Parts & Photos" tab shows the parts card and a Photos card matching the prototype (`staff.js` photo card and "Fotoğraf Ekle" form): list, attach-to select, camera/file input, preview, add button.
- Timeline events `media.added` and `media.voided` with TR/EN/ES labels.

## Non-goals

- OCR, `intake_capture`, the camera/OCR simulation dialog and the intake-form photo field (slice 4).
- Photos on checklist items (PLAN: notes, photos and parts belong to the overall operation).
- Any object store (media stays on the mounted disk), image resizing pipeline, video, PDF, bulk upload, drag-and-drop, offline queueing.
- Amendments of closed visits and the audit viewer (3e).

## Anti-goals

- A photo readable by another tenant or by a user who may not read that visit.
- A path the client controls (path traversal) or a file type the server did not verify.
- A photo added or voided after the visit is closed or canceled.
- An orphan: bytes without rows, or rows without bytes, after a failed request.
- Role-name checks: access is by permission key and location.

## Approaches considered

1. **Chosen (A1): upload through the API** (multipart to NestJS/Fastify, server writes via `StoragePort`). Simple, validates content server side, the port keeps storage swappable without touching callers. Cost: file bytes pass through the API process (bounded by the size limit).
2. Rejected (A2): presigned direct upload. That is an object-store feature (the client writes straight to the store); a mounted disk has no such endpoint, so with local storage every upload must pass through the API anyway. Media lives only on the mounted disk; there is no S3 or other object store.
3. **Chosen (B1): serve files through an authenticated API route** that streams from the port. Rejected (B2): proxy serves the media directory directly; it would bypass tenant and location checks.
4. **Chosen (C1): store the original only**, no server-side resize. The PWA displays the original with CSS sizing. Rejected (C2): thumbnails now; it adds an image dependency and a second stored object for little pilot value.

## Design

### Storage port

`StoragePort` (server, `apps/server/src/media/storage/`): `put(key, bytes|stream, mime) → void`, `get(key) → { stream, size }`, `remove(key) → void`. Keys are server generated: `<tenantId>/<yyyy>/<mm>/<assetId>` (no client text, no extension). `LocalDiskStorage` writes under `MEDIA_PATH`, creating directories, writing to a temporary name then renaming, and rejecting any key that resolves outside the root. Wired by an injection token; an in-memory fake serves unit tests.

### Data (migration 0010)

- `media_asset(id, tenant_id, storage_key, mime_type, size_bytes, sha256, status, uploaded_by_membership_id, created_at)`; `status` is `stored` (only value in this slice; `quarantined` is reserved). CHECKs: `size_bytes > 0`, `mime_type` in the allowed set, `sha256` is 64 hex chars. Unique `(tenant_id, storage_key)`.
- `visit_media(id, tenant_id, visit_id, operation_id null, asset_id, purpose, linked_by_membership_id, created_at, voided_at null, voided_by_membership_id null, void_reason null)`. `purpose` is `intake` (no operation) or `operation` (operation set); a CHECK ties them together. Composite FKs keep the operation inside the same visit and tenant, as in 3b.
- RLS on both tables by `tenant_id`, same pattern and tests as the other tables. The existing visit-lock trigger approach is extended: inserting a `visit_media` row or voiding one is rejected unless the visit is `open`; assets are insert-only.
- Audit rows follow the existing audit trigger convention.

### Server routes (`apps/server/src/media/`)

| Route | Permission | Notes |
| --- | --- | --- |
| `POST /visits/:id/media` | `media.add` | multipart: one `file` part, fields `operationId?` and `purpose`-derived; returns the visit media item |
| `GET /visits/:id/media` | `history.read` | non-voided items with actor and time |
| `GET /media/:linkId/content` | `history.read` | streams the bytes; `Content-Type` from the stored mime, `X-Content-Type-Options: nosniff`, `Cache-Control: private` |
| `POST /visits/:id/media/:linkId/void` | `media.void_open` | body `version?` not needed; `reason` (1–500) |

- Order of checks (as in 3b/3c): visit row `FOR UPDATE` → `404` → `403 wrong_location` (write routes) → `409 visit_not_open` → operation belongs to visit and is not voided (`404`/`422 operation_invalid`) → file validation.
- File validation: allowed `image/jpeg`, `image/png`, `image/webp`, `image/heic`/`image/heif` (phone cameras); the type is decided by sniffing magic bytes, not the client header or filename. Limit 10 MB per file (config `MEDIA_MAX_BYTES`, default 10485760); over limit → `413 file_too_large`; wrong type → `415 unsupported_media_type`; no file → `422`. Max 50 live photos per visit → `409 media_limit_reached` (protects the disk).
- Failure handling: bytes are written first to the port, then rows in the transaction; if the transaction fails the bytes are removed (best effort, logged). A periodic orphan sweep is out of scope and noted in the plan as a deferred item.
- The client filename is never stored or used; the item shows the server-generated label (time and actor) like the prototype shows name, target, actor, date.
- `@fastify/multipart` registered with `limits.fileSize` and `files: 1`.
- Contracts (`@ge/contracts`): `VisitMediaItem`, `VoidMediaRequest`, error codes; the API client is regenerated (upload uses `FormData`; the orval client needs a small custom mutator or a hand-written upload call, decided in the plan).

### Staff PWA

- **Parts & Photos tab:** Photos card under the parts card: items (▧ label, target badge "Araç kabulü" / "İşlem: …", actor · date), a thumbnail loaded through the authenticated content route (blob URL), "Fotoğraf yok." empty state; for editable visits the form: attach-to select, `<input type="file" accept="image/*" capture="environment">` plus a plain file picker, preview, "＋ Fotoğraf Ekle" button, and a void control with reason on each item (permission-gated). Locked visits show the list read-only with the existing locked callout.
- Client-side checks mirror the server (type, size) for fast feedback; server errors map to localized messages.
- i18n TR/EN/ES for all strings; `media.added`, `media.voided` added to `EVENT_CODES` with translations in every locale (locale parity test).
- Parity: per the standing rule, add the Parts & Photos tab to `parity-capture.ts`, run `test:visual`, compare the screenshot pair with the prototype and record the verdict in `docs/PARITY.md`.

### Tests

- Server unit: key generation and traversal rejection, `LocalDiskStorage` (put/get/remove, atomic rename), magic-byte sniffing.
- Server integration: upload success (rows, bytes, event, audit), operation link, wrong type (renamed `.exe` with image header claim), oversize, limit reached, closed/canceled visit rejected, wrong location 403, missing permission 403, void then hidden, voided link content still blocked for lists, two-tenant isolation including guessed link ids on the content route, RLS direct-query denial, failed transaction removes bytes.
- Staff unit: form states (permission, locked), preview and validation, list rendering, void flow, error mapping, locale parity.
- E2E: Tenant Admin signs in once, adds a photo to a visit and to an operation through the UI, sees both in the list, voids one, and sees the timeline entries; stays inside the sign-in rate limit (merged into `operations.spec.ts`).
- Stack check: the media path is a bind mount in compose and the file survives an `api` container restart.

### Docs

PLAN (3d paragraph, slice list), FLOWS (photo flow wording), ERD (`media_asset` status and void columns, constraints), WORKFLOW (e2e, visual check), README, `docs/PARITY.md`, `.env.example` (`MEDIA_MAX_BYTES`).

## Open points (my calls, easy to change)

- 10 MB and 50 photos per visit limits.
- Original only, no thumbnails.
- Reads need `history.read`, the same as the visit timeline.
- HEIC is accepted and stored as is; browsers that cannot render it show a placeholder tile (the phone usually converts to JPEG on upload).

## Left to the builder

Module layout inside `apps/server/src/media/`, the upload helper for the API client, the toast and preview component details, and error-code names beyond those listed (kept consistent with 3b and 3c).

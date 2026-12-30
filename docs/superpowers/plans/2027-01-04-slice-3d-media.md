# Slice 3d — Visit and Operation Photos Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans (inline, no subagents) to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Staff can attach photos (camera or file) to an open visit, either in general ("Araç kabulü") or to one operation; photos live on the mounted media disk behind a `StoragePort`, are served only through authenticated tenant- and location-aware routes, and can be voided while the visit is open.

**Architecture:** A new `apps/server/src/media/` module: `StoragePort` with a `LocalDiskStorage` adapter rooted at `MEDIA_PATH`, a `MediaService` (visit row locked `FOR UPDATE`, bytes written first, rows in the same transaction, bytes removed if the transaction fails) and a controller using `@fastify/multipart`. Migration 0010 adds `media_asset` and `visit_media` with RLS, audit and the open-visit lock. The staff Parts & Photos tab gets the Photos card.

**Tech Stack:** NestJS 12 + Fastify, `@fastify/multipart`, nestjs-zod, Drizzle ORM + PostgreSQL (Testcontainers), `@ge/contracts`, orval API client, React + TanStack Router/Query, `@ge/i18n` (tr/en/es), Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2027-01-04-slice-3d-media-design.md` (binding). Also `docs/PLAN.md` (lines 16, 34, 38), `docs/ERD.md` §C, `docs/FLOWS.md`, `docs/pwa-prototype/staff.js` (photo card, lines ~346–349).

## Global Constraints

- Branch `codex/feature/media-photos-12`, issue #12. Commit subject `#12: <summary>`; message ends with `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`, a blank line, then a last line `AI-claude-sonnet-5-5`. No push, PR or merge without the user's explicit approval.
- Run shell commands through `rtk` (use `pnpm run typecheck`). Before each task-done: `pnpm lint && pnpm run typecheck && pnpm test`, plus `pnpm --filter @ge/server test:int` when the task touches the server or database.
- After changing `@ge/contracts` or `@ge/i18n`, run `pnpm --filter <pkg> build`. After changing routes, run `pnpm api:generate`, commit the generated files, then `pnpm api:check` must be clean.
- Media is stored only on the mounted disk (`MEDIA_PATH`, compose bind mount `/data/media`). No S3 or other object store.
- Storage keys are server generated (`<tenantId>/<yyyy>/<mm>/<assetId>`); the client filename is never stored or used in any path. `LocalDiskStorage` rejects any key that resolves outside its root.
- Allowed types `image/jpeg`, `image/png`, `image/webp`, `image/heic`, `image/heif`, decided by magic bytes, never by client header or name. Limit `MEDIA_MAX_BYTES` (default 10485760) → `413 file_too_large`; wrong type → `415 unsupported_media_type`; missing file → `422`; more than 50 live photos on a visit → `409 media_limit_reached`.
- Routes: `POST /visits/:id/media` (`media.add`, `@RequireActiveLocation()`), `GET /visits/:id/media` (`history.read`), `GET /media/:linkId/content` (`history.read`), `POST /visits/:id/media/:linkId/void` (`media.void_open`, `@RequireActiveLocation()`, body `reason` 1–500 trimmed). Permission checks use keys, never role names.
- Write-route check order: lock visit `FOR UPDATE` → `404` → `403 wrong_location` → `409 visit_not_open` → operation belongs to the visit and is not voided (`422 operation_invalid`) → file validation → limit.
- Content responses: stored mime as `Content-Type`, `X-Content-Type-Options: nosniff`, `Cache-Control: private, max-age=0`. A voided link's content stays unreachable through the list but the bytes and rows are kept.
- Timeline events (`subject_type 'visit'`, `visit_id` set, the visit's `location_id`): `media.added` (eventData `{ linkId, operationId }`) and `media.voided`; both added to `EVENT_CODES` in `apps/staff/src/front-desk/history` with TR/EN/ES labels.
- Prototype wording (Turkish): card "Fotoğraflar", "Fotoğraf yok.", "Bağlanacak yer", "Araç kabulü (genel)", "İşlem: <başlık>", "＋ Fotoğraf Ekle", toast "Fotoğraf eklendi". After UI work, compare with the prototype (`pnpm --filter @ge/e2e test:visual`) and record the verdict in `docs/PARITY.md`.
- Staff sign-in is limited to 10/min/IP: add the e2e steps to `e2e/tests/operations.spec.ts`; add no new sign-ins.
- No secrets or personal paths in the repo. Docs change in the same task as behaviour.

## Review Focus

1. **A photo read across tenants or locations.** Expected: guessed link ids from another tenant → `404` on list, content and void; direct SQL as another tenant sees no rows (RLS). Tests: Tasks 1 and 4.
2. **Disguised files.** Expected: a non-image body with an image Content-Type or `.jpg` name → `415`; an image over the limit → `413`; no bytes left on disk after either. Tests: Tasks 3 and 4.
3. **Path escape.** Expected: keys with `..`, absolute paths or null bytes are rejected by `LocalDiskStorage`; filenames from the client never reach the disk. Test: Task 3.
4. **Failed or racing writes.** Expected: if the transaction fails the written bytes are removed; add vs close racing gives one consistent outcome (the added photo exists only if the visit was still open); the 50-photo limit holds under two parallel uploads. Tests: Task 4.
5. **Closed, canceled or voided targets.** Expected: add/void on a closed or canceled visit → `409 visit_not_open` (also by direct SQL via trigger); attaching to a voided operation or an operation of another visit → `422 operation_invalid`. Tests: Tasks 1 and 4.

---

### Task 1: Media tables, RLS, audit and lock (migration 0010)

**Files:**
- Create: `apps/server/src/db/schema/media.ts`, `apps/server/drizzle/0010_media.sql` (via `drizzle-kit generate --custom --name media` for the RLS/trigger part; table DDL generated from the schema), `apps/server/test/db/media-schema.int.test.ts`.
- Modify: `apps/server/src/db/schema/index.ts` (export), `docs/ERD.md` §C (columns, constraints).

**Interfaces:**
- Produces table `media_asset(id, tenant_id, storage_key, mime_type, size_bytes, sha256, status, uploaded_by_membership_id, created_at)`: `status` `'stored'` only; CHECKs `size_bytes > 0`, mime in the five allowed types, `sha256 ~ '^[0-9a-f]{64}$'`; unique `(tenant_id, storage_key)`.
- Produces table `visit_media(id, tenant_id, visit_id, operation_id null, asset_id, purpose, linked_by_membership_id, created_at, voided_at null, voided_by_membership_id null, void_reason null)`: `purpose` `'intake' | 'operation'` with CHECK `(purpose='intake') = (operation_id IS NULL)`; composite FKs keep `(tenant_id, visit_id)`, `(tenant_id, operation_id)`, `(tenant_id, asset_id)` consistent as in 3b; CHECK `voided_at` and `void_reason` set together.
- Produces RLS (`platform_all`, `tenant_isolation`) and `*_audit` triggers on both tables; trigger `visit_media_visit_lock BEFORE INSERT OR UPDATE OR DELETE ON visit_media` raising `visit_not_open` when the visit is not open (extend `reject_when_visit_not_open()` to read `NEW.visit_id`/`OLD.visit_id` when `TG_TABLE_NAME = 'visit_media'`). `media_asset` rows are insert-only: a trigger rejects UPDATE and DELETE.

- [ ] **Step 1: Write the failing test** `media-schema.int.test.ts` (as `ge_app` with tenant context, `seed.visit`, `seed.operation`): asset+link insert succeeds; intake link with an operation fails; operation link without one fails; link to an operation of another visit fails; bad mime, zero size, bad sha fail; duplicate storage key fails; void needs both `voided_at` and `void_reason`; another tenant's session sees no rows and cannot insert a link to this tenant's visit; closing the visit then inserting or voiding a link fails with `visit_not_open`; updating or deleting an asset fails; audit rows exist for insert and void.
- [ ] **Step 2:** Run `rtk pnpm --filter @ge/server test:int media-schema`. Expected: FAIL (tables missing).
- [ ] **Step 3:** Define the Drizzle tables in `media.ts` (CHECKs declared in the tables so `drizzle-kit check` stays clean), generate the migration, hand-write RLS, audit, lock and insert-only trigger in the SQL file (owner role as in `0008`; replace the function with `CREATE OR REPLACE`).
- [ ] **Step 4:** Run the test again plus `rtk pnpm --filter @ge/server exec drizzle-kit check`. Expected: PASS, no drift. Update `docs/ERD.md` §C (status, void columns, constraints).
- [ ] **Step 5:** Commit `#12: add media tables with RLS, audit and visit lock`.

---

### Task 2: Contracts

**Files:**
- Create: `packages/contracts/src/schemas/visit-media.ts`, `packages/contracts/src/schemas/visit-media.test.ts`.
- Modify: `packages/contracts/src/index.ts`.

**Interfaces:**
- Produces `VisitMediaItemSchema` `{ id, visitId, operationId: uuid|null, purpose: 'intake'|'operation', mimeType, sizeBytes, addedBy: string, createdAt: string(ISO UTC), voidedAt: string|null }`, `VisitMediaListSchema` `{ media: VisitMediaItem[] }`, `VoidMediaRequestSchema` `{ reason: string (1–500, trimmed) }`, constants `MEDIA_ALLOWED_MIME_TYPES`, `MEDIA_MAX_PER_VISIT = 50`, and error-code list `file_too_large | unsupported_media_type | media_limit_reached | operation_invalid | visit_not_open`.

- [ ] **Step 1:** Write the failing `visit-media.test.ts`: item parses a valid sample; void reason blank-only and 501 chars fail, 500 passes after trim; allowed mime list contains exactly the five types.
- [ ] **Step 2:** Run `rtk pnpm --filter @ge/contracts test`. Expected: FAIL.
- [ ] **Step 3:** Implement the schemas and export them; `pnpm --filter @ge/contracts build`.
- [ ] **Step 4:** Run the contracts tests. Expected: PASS.
- [ ] **Step 5:** Commit `#12: add media contracts`.

---

### Task 3: Storage port, local disk adapter, sniffing and config

**Files:**
- Create: `apps/server/src/media/storage/storage.port.ts`, `local-disk.storage.ts`, `local-disk.storage.test.ts`, `apps/server/src/media/sniff.ts`, `sniff.test.ts`, `apps/server/src/media/storage/memory.storage.ts` (test fake).
- Modify: `apps/server/src/config/env.ts` and `env.test.ts` (`MEDIA_PATH` default `./.data/media`, `MEDIA_MAX_BYTES` default 10485760, positive integer), `.env.example` (`MEDIA_MAX_BYTES`), `compose.yaml` (pass `MEDIA_PATH=/data/media` and `MEDIA_MAX_BYTES` to the api service if not already set).

**Interfaces:**
- Produces `interface StoragePort { put(key: string, data: Buffer, mime: string): Promise<void>; get(key: string): Promise<{ stream: Readable; size: number }>; remove(key: string): Promise<void> }` and injection token `STORAGE_PORT`.
- Produces `sniffImageType(head: Buffer): 'image/jpeg'|'image/png'|'image/webp'|'image/heic'|'image/heif'|null` (JPEG `FF D8 FF`, PNG signature, WebP `RIFF….WEBP`, HEIC/HEIF `ftyp` brands `heic heix mif1 msf1 heif`).
- Produces `buildStorageKey(tenantId, assetId, now: Date): string` → `<tenantId>/<yyyy>/<mm>/<assetId>` (UTC).

- [ ] **Step 1:** Write failing tests: `sniff.test.ts` (each of the five signatures detected; text, empty and a PE `MZ` header return null; a JPEG-named buffer with non-image bytes returns null); `local-disk.storage.test.ts` in a temp directory (put then get returns the bytes and size; put writes via a temporary name then renames, leaving no `.tmp` file; remove deletes and a second remove does not throw; keys with `..`, a leading `/`, backslashes or a null byte reject; nested directories are created); `env.test.ts` cases for the defaults and for an invalid `MEDIA_MAX_BYTES`.
- [ ] **Step 2:** Run `rtk pnpm --filter @ge/server test media sniff env`. Expected: FAIL.
- [ ] **Step 3:** Implement the port, `LocalDiskStorage` (resolve the key under the root and compare with the root prefix), the in-memory fake, `sniffImageType`, `buildStorageKey`, and the env fields.
- [ ] **Step 4:** Run the tests again. Expected: PASS.
- [ ] **Step 5:** Commit `#12: add storage port, local disk adapter and image sniffing`.

---

### Task 4: Media service, routes and integration tests

**Files:**
- Create: `apps/server/src/media/media.service.ts`, `media.controller.ts`, `media.module.ts`, `apps/server/test/media/media.int.test.ts`.
- Modify: `apps/server/src/app/` module wiring and `main.ts` (register `@fastify/multipart` with `limits: { fileSize: MEDIA_MAX_BYTES, files: 1 }`), `apps/server/package.json` (add `@fastify/multipart`), the history event helper if the codes need registering server side.

**Interfaces:**
- Consumes: Task 1 tables; Task 2 schemas and error codes; Task 3 `STORAGE_PORT`, `sniffImageType`, `buildStorageKey`; `HistoryWriter` and the `RequirePermissions` / `RequireActiveLocation` / `Tx` decorators as used in `operations.controller.ts`.
- Produces the four routes in Global Constraints. `MediaService.add(tx, actor, visitId, file: { data: Buffer }, operationId: string | null): Promise<VisitMediaItem>`, `list(tx, visitId): Promise<VisitMediaList>`, `content(tx, linkId): Promise<{ stream, mime, size }>`, `void(tx, actor, visitId, linkId, reason): Promise<VisitMediaItem>`.
- The controller reads the multipart stream into a buffer bounded by the limit (a truncated stream → `413`). The `operationId` form field is optional (absent = intake).

- [ ] **Step 1: Write the failing integration test** `media.int.test.ts` (Testcontainers app, memory or temp-dir storage): upload success returns the item and creates asset, link, bytes, one `media.added` event and audit rows; operation link works; renamed non-image (image Content-Type, text body) → `415` with no bytes and no rows; oversize → `413` with no bytes; no file → `422`; 51st photo → `409 media_limit_reached`, and two parallel uploads at 49 give exactly one success; add on a closed and on a canceled visit → `409 visit_not_open`; another operation's id, a voided operation's id → `422 operation_invalid`; wrong location → `403 wrong_location`; Reception/Technician without `media.void_open` → `403` on void, with `media.add` → `201` on add; list hides voided items; content returns the bytes with `nosniff` and `private` headers; content of a voided link → `404`; void records `media.voided` and keeps bytes and rows; second void → `409`; a foreign tenant's link id → `404` on list, content and void; a simulated storage `put` success followed by a failing transaction removes the bytes; add racing a close yields either success-before-close or `409 visit_not_open`, never a photo on a closed visit.
- [ ] **Step 2:** Run `rtk pnpm --filter @ge/server test:int media`. Expected: FAIL (routes missing).
- [ ] **Step 3:** Implement service, controller, module and multipart registration; order of checks as in Global Constraints; compute `sha256` with `node:crypto`; write bytes after validation and remove them in a `catch` if the transaction throws.
- [ ] **Step 4:** Run the media integration test, then the whole server suite `rtk pnpm --filter @ge/server test:int`. Expected: PASS.
- [ ] **Step 5:** Commit `#12: add media service and routes`.

---

### Task 5: API client and timeline labels

**Files:**
- Create: `packages/api-client/src/upload-media.ts` (+ test), generated files via `pnpm api:generate`.
- Modify: `packages/api-client/src/index.ts`, `apps/staff/src/front-desk/history/` event codes and rendering, `packages/i18n/src/locales/{tr,en,es}/common.json` (event labels), `apps/staff/src/front-desk/history/*.test.tsx` locale parity cases.

**Interfaces:**
- Produces generated hooks `useListVisitMedia(visitId)`, `useVoidVisitMedia()`, and a hand-written `uploadVisitMedia(visitId: string, file: File, operationId?: string): Promise<VisitMediaItem>` (multipart `FormData`, using the same base URL and bearer token mechanism as the generated client) plus `visitMediaContentUrl(linkId)` and a `useMediaBlobUrl(linkId)` hook returning an object URL fetched with auth headers (revoked on unmount).
- Produces `EVENT_CODES` entries `media.added`, `media.voided` with TR/EN/ES labels.

- [ ] **Step 1:** Write failing tests: `upload-media.test.ts` (sends `FormData` with `file` and optional `operationId`, adds the auth header, maps `413`/`415`/`409`/`422` bodies to typed errors); a history test that both new event codes render a label in all three locales.
- [ ] **Step 2:** Run `rtk pnpm --filter @ge/api-client test` and `rtk pnpm --filter @ge/staff test history`. Expected: FAIL.
- [ ] **Step 3:** Run `pnpm api:generate`; implement the helpers and the labels; `pnpm --filter @ge/i18n build`.
- [ ] **Step 4:** Run both suites and `pnpm api:check`. Expected: PASS, "api-client is up to date".
- [ ] **Step 5:** Commit `#12: add media API client and timeline labels`.

---

### Task 6: Photos card in the Parts & Photos tab

**Files:**
- Create: `apps/staff/src/front-desk/visits/photos/photos-card.tsx`, `photo-form.tsx`, `photo-item.tsx`, `use-photo-error.ts`, `apps/staff/src/front-desk/visits/photos.test.tsx`.
- Modify: `apps/staff/src/front-desk/visits/parts-tab.tsx` (replace the placeholder section), `packages/i18n/src/locales/{tr,en,es}/common.json` (`photos` group), `e2e/support/parity-capture.ts` (Parts & Photos tab), `docs/PARITY.md`.

**Interfaces:**
- Consumes: Task 5 hooks and `uploadVisitMedia`; the operations list for the "attach to" options; the visit's editable state and the permission keys already passed to the tab.
- Produces `PhotosCard({ visitId, editable, canAdd, canVoid })`.

- [ ] **Step 1:** Write failing `photos.test.tsx` (using `renderApp`): empty state "Fotoğraf yok."; list shows target badge ("Araç kabulü" or "İşlem: …"), actor and date, and a thumbnail from the content route; form shows the attach-to select ("Araç kabulü (genel)" plus non-voided operations), a file input with `accept="image/*"` and `capture="environment"`, a preview after choosing a file, and submit disabled until a file is chosen; a non-image or over-limit file shows the localized error without any request; successful upload refreshes the list and shows the "Fotoğraf eklendi" status; server `413`/`415`/`409 media_limit_reached` map to localized messages; void asks for a reason and removes the item; no `media.add` → no form (warn callout); closed/canceled visit → list only with the locked callout; no `media.void_open` → no void control; tr/en/es keys exist.
- [ ] **Step 2:** Run `rtk pnpm --filter @ge/staff test photos`. Expected: FAIL.
- [ ] **Step 3:** Implement the components and strings (theme tokens `bg-surface`, `shadow-card`, `StatusBadge`, same layout as the operations cards); replace the placeholder in `parts-tab.tsx`.
- [ ] **Step 4:** Run the staff suite, then `rtk pnpm --filter @ge/e2e test:visual`; read the Parts & Photos screenshot pair against the prototype and record the verdict in `docs/PARITY.md`; fix visible differences. Expected: tests PASS, verdict recorded.
- [ ] **Step 5:** Commit `#12: add photos card to the parts and photos tab`.

---

### Task 7: End-to-end, stack check, docs and full checks

**Files:**
- Modify: `e2e/tests/operations.spec.ts` (photo steps), `docs/PLAN.md` (3d paragraph, slice list), `docs/FLOWS.md` (photo flow), `docs/WORKFLOW.md` (e2e and visual check), `README.md`, `.env.example`.

- [ ] **Step 1:** Extend `operations.spec.ts` (no new sign-in): after the existing operation steps, upload a small generated PNG to the visit (intake) and another to the operation through the UI; assert both list items with their target badges; void one with a reason; assert the timeline shows `media.added` twice and `media.voided` once; assert the closed visit shows the list read-only.
- [ ] **Step 2:** Rebuild the stack (`docker compose up -d --build api proxy`), run the e2e step, and confirm the file exists on the bind-mounted media path and survives `docker compose restart api` (content route still returns it). Expected: PASS.
- [ ] **Step 3:** Update PLAN, FLOWS, WORKFLOW, README; mark 3d delivered and 3e next.
- [ ] **Step 4:** Run `pnpm lint`, `pnpm run typecheck`, `pnpm test`, `pnpm --filter @ge/server test:int`, `pnpm --filter @ge/e2e exec playwright test`, `pnpm --filter @ge/e2e test:visual`, `pnpm format:check`, `pnpm api:check`, `pnpm --filter @ge/server exec drizzle-kit check`. Expected: all green; wait ~70 s between repeated e2e/visual runs (sign-in limit). Clean `e2e/test-results` and `e2e/visual-output`.
- [ ] **Step 5:** Commit `#12: add photo end-to-end test and close slice 3d docs`.

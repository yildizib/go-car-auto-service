# Slice 4a — Server-side OCR for intake: design

Status: approved and implemented (issue #18). Parent spec: [PWA platform design](2026-12-29-pwa-platform-design.md) §11, slice 4. Slice 3 is merged. Slice 4 is split like slice 3: **4a (this document) delivers OCR**; 4b delivers platform support sessions, home summaries, off-site backups, PWA and locale audit tests and the pilot runbook. Flows: FLOWS F4 (capture) and F5 (intake); data: ERD `INTAKE_CAPTURE`.

## Intent

Reception reads a plate, a VIN and an odometer from the vehicle at the counter. Typing them is slow and error prone. This slice lets staff photograph the plate, VIN plate or dashboard, shows what the server read as a **candidate**, and lets the person confirm or correct it. The photo stays with the visit as proof of what was on the vehicle at drop-off, and the outcome (manual, confirmed or corrected) is recorded.

## Goals

- `POST /intake/scan` reads one image for one field (`plate`, `vin` or `odometer`) and returns a candidate. It stores nothing.
- The intake wizard offers a "Scan" action beside the plate and VIN fields (step 2, new vehicle) and the odometer field (step 3). The candidate is always shown for confirmation or correction; it never fills a field silently.
- After the visit is created, the wizard uploads the held photos as intake photos (existing `media.add` route) and records one `intake_capture` row per field that went through the capture step.
- OCR is optional: when it is disabled, down, slow or finds nothing, the person types the value and the wizard never blocks.
- Models are **embedded in the image**: the OCR container works without internet access.
- Every scan is audited. Authorization is by permission key only (see below).

## Non-goals

- OCR of other fields (customer, VIN of a foreign plate format, parts labels) or of documents.
- Storing scanned images that are not attached to a visit; scan-only calls keep nothing.
- Learning from corrections, per-tenant tuning, or any model training.
- A "draft visit" before the wizard finishes, or media without a visit (rejected approaches below).
- Thumbnails, orphan sweep and the other 3d deferred items.

## Anti-goals

- Writing an unconfirmed OCR value into a vehicle or visit.
- A wizard that cannot be finished because OCR is unavailable.
- Any call to an external OCR service or any model download at runtime.
- Capture records that disagree with what was actually saved.

## Constraints

- Server-side OCR (decided in the platform design). Compose stack: only the proxy is exposed; the OCR service is reachable only on the internal network.
- Media lives only on the local mounted disk; the OCR service never gets the media mount and never persists an image.
- All instants are UTC. Authorization is by permission key; logging binds every actor and outcome.
- PaddleOCR on CPU needs roughly 1.5–2 GB RAM; record the measured minimum in the README runbook.

## Approaches considered

- **A. Scan, then attach (chosen).** `POST /intake/scan` is stateless. The wizard keeps the picked images in browser memory, and after the visit exists it uploads them as intake photos and records the captures. Cost: if the upload fails after the visit was created, the visit exists without the photo; the wizard offers a retry, and the Photos card still accepts a manual upload.
- **B. Draft visit first.** Create the visit at the vehicle step so photos can be stored immediately. Rejected: it adds a "draft" status that interacts with the 3c closure rules and the open-visit lock, and abandoned wizards would leave orphan visits.
- **C. Orphan media first, link later.** Rejected: it breaks the rule that every media link belongs to a visit and enlarges the orphan-file problem that 3d deliberately deferred.

How the OCR service gets the bytes: the API forwards the image to the OCR service over the internal network (multipart). A shared mount was rejected so the OCR container stays stateless and has no access to tenant media.

## Design

### OCR service (`apps/ocr`)

- `POST /ocr` takes multipart `file` and `field`. It returns `{ "candidate": string | null, "confidence": number | null }`. The stub's `assetId` contract is removed. `/health` stays and reports `ready` only after the models are loaded.
- Engine: PaddleOCR (PP-OCR mobile detection and recognition, Latin alphabet), CPU only, loaded once at start-up. The Dockerfile build stage downloads the model files; the runtime stage copies them and sets offline mode, so a start-up with no network works. If PaddlePaddle has no wheel for the image's Python version, the same PaddleOCR models run through ONNX Runtime (RapidOCR); the builder picks one and records the choice in the plan.
- The engine returns text lines with scores. A pure parser per field turns them into a candidate:
  - `plate`: upper-case letters and digits only. A match for the Turkish pattern (province `01`–`81`, one to three letters, two to four digits) wins. Otherwise the longest alphanumeric token of at least four characters is returned with its own (lower) confidence, because foreign plates are free text.
  - `vin`: 17 characters from `A-HJ-NPR-Z0-9`. Common confusions are repaired (`O`→`0`, `I`→`1`, `Q`→`0`). The check digit is not enforced because non-North-American VINs do not use it.
  - `odometer`: the longest digit run of one to seven digits, after dropping separators and unit text (`km`, `mi`).
- Images larger than the limit or not decodable return `422` with `code`. The service never writes the image to disk and never logs its content or the recognized text.

### API (`apps/server`)

- `POST /intake/scan`, multipart `file` and `field`. Permission `visit.create` and an active location (the same keys as starting an intake). The file is checked with the existing content sniffing (JPEG, PNG, WebP) and the existing `MEDIA_MAX_BYTES` limit. Rate limit: 30 scans per minute per user.
- Response: `{ available: boolean, candidate: string | null, confidence: number | null }`.
  - OCR disabled (`OCR_ENABLED=false`), unreachable, timed out (`OCR_TIMEOUT_MS`, default 8000) or failing: `200` with `available: false`. The API never turns an OCR failure into an error for the caller.
  - OCR answered with nothing: `available: true`, `candidate: null`.
- Each call writes an `ocr.scan` audit row in the request transaction: actor, location, field, `available`, whether a candidate was found and its confidence. The image and the recognized value are not copied into audit JSON (a plate or odometer is business data, and the confirmed value is stored in `intake_capture` anyway). A denied call is covered by the existing `access.denied` filter.
- `POST /visits/:id/intake-captures`, body `{ captures: [{ field, decision, ocrCandidate, confirmedValue, assetId }] }`, at most three entries and one per field. Permission `visit.create`, active location equal to the visit's location, visit `open`. Rules:
  - `decision` is `manual` (no candidate), `confirmed` (candidate equals confirmed value) or `corrected` (candidate present and different).
  - `confirmedValue` must equal what was saved: the normalized plate or VIN of the visit's vehicle, or the visit's odometer. A mismatch is `422 capture_mismatch`; capture rows never disagree with the record.
  - `assetId`, when present, must be a live intake photo of the same visit; otherwise `422 asset_invalid`. It is null when the person had no photo or lacked `media.add`.
  - Response `201` with the stored rows. Stale or repeated posts for a field already captured return `409 capture_exists`.
- Env: `OCR_ENABLED` (default `true`), `OCR_TIMEOUT_MS` (default `8000`), in `.env.example` and the Compose `api` service. `OCR_URL` exists already.

### Data (migration `0012_intake_capture.sql`)

- Table `intake_capture` as in the ERD: `id`, `tenant_id`, `visit_id`, `asset_id` (nullable, FK to `media_asset`), `field_name` (`plate`, `vin`, `odometer`), `ocr_candidate` (nullable), `confirmed_value` (non-blank), `decision` (`manual`, `confirmed`, `corrected`), `confirmed_by` (membership), `confirmed_at` (server time).
- CHECKs tie `decision` to the candidate (manual ⇒ candidate null; confirmed ⇒ candidate = confirmed value; corrected ⇒ candidate not null and different). Unique `(visit_id, field_name)`. Composite FK keeps tenant, visit and asset consistent.
- Forced RLS like every tenant table, `audit_row_change()` trigger, append-only (update and delete revoked), insert rejected once the visit is not `open` by the existing lock trigger pattern.

### Staff app (`apps/staff`)

- A small `ScanField` control wraps an input: a camera/file button (`accept="image/*"`, `capture="environment"`), the downscale step, the call, and the result bar.
- Before scanning, the image is downscaled in the browser to at most 1600 px on the long side and re-encoded as JPEG. That keeps the upload small and also converts HEIC photos that the server does not accept. The **original** file is what is later attached to the visit.
- Result bar: the candidate with its confidence, `Use` and `Edit`. Low confidence (below 0.6) is labelled "uncertain". `Use` fills the field (decision `confirmed`); changing the filled text afterwards makes it `corrected`; a value typed without any scan is `manual`; no capture row is written for a field that was never scanned or photographed. `available: false` shows a short "type it instead" note and nothing else changes.
- The wizard keeps `{ field, file, candidate }` per field in memory. On submit, after the visit is created, it uploads each file with `media.add`, then posts the captures. If an upload or the capture post fails, the result screen shows what failed and a retry; the visit itself is already valid.
- Texts exist in `tr`, `en` and `es`. The prototype's camera/OCR dialog is the visual reference (checked in the parity pass).

### Permissions

No new permission keys. Scan and capture follow `visit.create`; photo upload follows `media.add`. A person who can start an intake but cannot add media still gets OCR help; their captures are recorded without an asset. Nothing branches on a role name.

## Testing

- **OCR service (pytest):** parser unit tests per field (Turkish plates, foreign plates, VIN confusions, odometer with separators and units, empty input); one model smoke test on a synthetic image rendered in the test with a clear plate, marked so it runs in CI where the models are present.
- **Server integration (Testcontainers + a local fake OCR HTTP server):** scan success, nothing found, OCR disabled, unreachable and timed out (all `200 available:false`), bad file (`415`, `413`), permission and location denial (audited `access.denied`), rate limit, `ocr.scan` audit row without the value; captures: decisions and CHECKs, `capture_mismatch`, `asset_invalid`, `capture_exists`, closed visit, cross-tenant `404`, RLS and append-only schema test.
- **Staff (Vitest):** `ScanField` states (candidate, low confidence, unavailable, use, edit), wizard hold-and-submit order, partial failure with retry, three locales render.
- **E2E (Playwright, real stack):** Reception scans a generated plate image at step 2, confirms, finishes the intake, and sees the photo and the captured plate on the visit; the audit view shows `ocr.scan`. The `OCR_ENABLED=false` path is covered by the integration test.
- **Parity:** the scan control and result bar against the prototype dialog, recorded in `docs/PARITY.md`.

## Docs to update in the same change

`docs/FLOWS.md` (F4, F5), `docs/ERD.md` (`INTAKE_CAPTURE` rules and migration), `docs/PLAN.md` (4a coverage paragraph, 4b still open), `docs/WORKFLOW.md` (OCR and e2e rows), `docs/PARITY.md`, `README.md` (OCR RAM minimum, offline models), `.env.example`, `compose.yaml`, and the OCR service description in `apps/ocr/pyproject.toml` and its Dockerfile comment.

## Left to the builder

- PaddlePaddle versus ONNX Runtime for the engine (decided by wheel availability; same models).
- Exact confidence calibration for the "uncertain" label, kept at 0.6 unless fixtures show otherwise.
- Whether the rate limit key is the user id or the IP, as long as one user cannot exceed 30 scans per minute.
- Image size of the OCR container; record it with the RAM minimum.

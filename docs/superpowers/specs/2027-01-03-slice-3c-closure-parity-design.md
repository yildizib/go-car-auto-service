# Slice 3c — Visit closure, cancellation and screen parity: design

Status: draft for user approval (issue #10). Parent spec: [PWA platform design](2026-12-29-pwa-platform-design.md) §11, slice 3. Slice 3 is delivered in parts: 3a templates (merged), 3b operations (merged), **3c closure, cancellation and screen parity** (this document), 3d media, 3e amendments and audit view. Normative sources: [PLAN.md](../../PLAN.md), [FLOWS.md](../../FLOWS.md) F10, [ERD.md](../../ERD.md) §A/B. Builds on [slice 3b](2027-01-02-slice-3b-operations-design.md).

## Intent

Let a Chief or Tenant Admin finish a visit: close it (handing the vehicle over) or cancel it, after which it is read-only. In the same slice, bring the staff screens in line with `docs/pwa-prototype`, which they currently match only in colors and fonts, not in layout.

## Goals

- **Close** an open visit: result summary (required), the pickup person's name (required), a reason for pending checklist items (required if any item is `pending`). The server writes a pickup `visit_handover`, `closed_at`, status `closed` and one timeline event in one transaction. Delivering staff and instant come from the session and the server clock; the client sends no event time.
- **Cancel** an open visit: reason (required), status `canceled`, no handover, one timeline event.
- After either, the visit is read-only (the 3b trigger already locks the operation tables; this slice locks the visit row's own fields).
- **Screen parity:** produce a side-by-side difference list (staff screens vs prototype), then fix it. The visit detail becomes a header plus four tabs: Operations, Parts & Photos, Timeline, Handover / Cancel.
- A stronger visual check: per major screen, a screenshot of the prototype and of the app side by side, with the verdict recorded in `docs/`.

## Non-goals

- Media upload and the Photos card content (3d; the tab shows the parts card and a placeholder). Amendments of closed visits and the audit viewer (3e). OCR (slice 4).
- Pixel-exact matching. The bar is layout, component and wording parity.
- Collecting the pickup person's national ID or phone (name only, per FLOWS F10).

## Anti-goals

- A closed or canceled visit that can be changed, or closed twice.
- A close that skips the pending-item explanation, or whose event time comes from the client.
- Two users closing/canceling concurrently with both succeeding.
- Role-name checks: access is by permission keys and the visit's location.

## Approaches considered

1. **Chosen (A1): two endpoints**, `POST /visits/:id/close` and `POST /visits/:id/cancel`. Each maps to its own permission with `@RequirePermissions`, and each has its own Zod body.
2. Rejected (A2): one endpoint with a `kind` discriminator. It moves permission checks into the controller and mixes two schemas.
3. **Chosen (B1): full parity pass** in this slice: difference list first, then visit detail rebuilt in tabs, then other screens. Rejected (B2): tabs only; it leaves the reported mismatch partly open.

## Design

### Server

| Route | Permission | Body | Result |
| --- | --- | --- | --- |
| `POST /visits/:id/close` | `visit.close` | `version`, `resultSummary` (1–4000), `pickupName` (1–200), `pendingItemsReason?` (1–2000) | updated visit detail |
| `POST /visits/:id/cancel` | `visit.cancel` | `version`, `cancellationReason` (1–2000) | updated visit detail |

- Order of checks: lock the visit row `FOR UPDATE` → `404` unknown → `403 wrong_location` → `409 visit_not_open` (already closed/canceled) → `409 version_conflict` (stale `version`) → `422`-style validation errors (`pending_reason_required` when pending items exist and no reason, or reason sent while none pending is ignored).
- Pending items are counted inside the locked transaction from non-voided operations' `operation_checklist_item` rows with status `pending`. The client's count is advisory only.
- Close writes: `service_visit.status='closed'`, `result_summary`, `pending_items_reason`, `closed_at = now()` (server), `version+1`; one `visit_handover(kind='pickup', name, staff_membership_id = actor, occurred_at = now())`; history event `visit.closed` with the counts in `eventData`.
- Cancel writes status `canceled`, `cancellation_reason`, `version+1`, history event `visit.canceled`. No handover, no `closed_at`.
- Migration `0009`: CHECK constraints on `service_visit`: `closed` requires `closed_at` and `result_summary`; `canceled` requires `cancellation_reason`; `open` requires all three empty. Plus a trigger rejecting changes to a visit's descriptive fields once it is not `open` (status itself is immutable after leaving `open`). Amendments (3e) will later relax this under `visit.amend_closed`.
- Contracts in `@ge/contracts`, API client regenerated, OpenAPI check clean.

### Staff PWA

- **Visit detail** (matches prototype `staff.js`): back link "← Ziyaret Listesi"; title plate · visit id; subtitle customer · location · km; status badge; "Servis Geçmişi" ghost button; a read-only callout when the visit is closed/canceled or the location differs; tabs İşlemler / Parça & Foto / Zaman Çizelgesi / Teslim / İptal. The existing work section moves into the first two tabs, the timeline into the third.
- **Handover / Cancel tab:** pill switch "Teslim Ederek Kapat" / "İptal Et". Without the permission or on a locked visit, a warn callout replaces the form. Close form: summary callout (operation count, part count, pending items or "Bekleyen madde yok ✓"), result summary, pending-items reason (only when pending items exist), pickup name (prefilled with the drop-off name), accent button "Teslim Et ve Kilitle ✓". Cancel form: reason and a danger button "Ziyareti İptal Et". On success the app switches to the Timeline tab and shows a toast.
- i18n TR/EN/ES for every new string; `visit.closed` and `visit.canceled` added to `EVENT_CODES` with translations in all three locales.
- **Parity pass:** Task 1 produces `docs/PARITY.md` (or a section in WORKFLOW) listing screen-by-screen differences with before/after screenshots; the differences are fixed in the slice and the verdict is recorded. The e2e visual project gains per-screen layout checks (heading, tab set, key controls present) in addition to the token checks.

### Tests

- Server integration: close success (handover, closed_at, event), pending reason required, cancel success, double close/cancel → `visit_not_open`, stale version, wrong location, missing permission (Reception/Technician → 403), tenant isolation, concurrent close and cancel (exactly one wins), DB CHECK rejects invalid rows, closed visit rejects operation writes.
- Staff unit: tabs, hidden pending-reason field, permission and lock states, validation and error mapping, locale parity of new events.
- E2E: Tenant Admin signs in once, seeds via API, closes one visit and cancels another through the UI, checks timeline labels and read-only state. Sign-ins stay minimal (10/min/IP limit).

### Docs

PLAN (3c paragraph, slice list), FLOWS F10, ERD (visit constraints), WORKFLOW (parity check, e2e), README, the parity document.

## Left to the builder

Exact tab component structure, toast implementation, error-code names beyond those listed (kept consistent with 3b), and the format of the parity document.

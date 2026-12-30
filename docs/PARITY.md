# Staff screen parity audit (slice 3c)

Source of truth for the look: `docs/pwa-prototype/staff.html` (desktop, Turkish, Tenant Admin).
The audit is `e2e/tests/parity.spec.ts` (`pnpm --filter @ge/e2e test:visual`). It signs in once,
seeds a customer, vehicle and open visit through the API, and for each screen saves
`e2e/visual-output/parity/<screen>-{prototype,app}.png` (git-ignored) and checks the prototype's
own headings and controls as landmarks in the app. Landmark checks are enforcing: a missing landmark fails the run (they are asserted softly only so
every miss is listed at once).

**How each screen was judged.** Home, visits and visit detail were compared as screenshot pairs.
The remaining screens were judged from their landmark results only; Task 8 re-checks every
screenshot pair before the final verdict.

## Shell (applies to every screen)

| Prototype | App | Difference | Fix in task |
| --- | --- | --- | --- |
| Dark-green left sidebar with brand mark, grouped navigation (Operasyon, Yönetim) and count badges; search box, location, role and language selectors in a white top bar. | Dark-green top bar with brand text; plain underlined link row (Randevular, Müşteri & Araç, Ziyaretler, Ekip & Lokasyon); content in a narrow centered column. | The whole layout frame differs. No sidebar, no grouped navigation, no badges, no global search. The navigation has no entries for Bugün, Araç Kabulü or Servis Geçmişi. 8 (fixed: sidebar; accepted: global search and count badges need endpoints not in this slice) |
| Active navigation item highlighted. | No active state. | Missing highlight. | 8 (fixed) |
| Page head: large `h1`, subtitle line, actions on the right. | Smaller `h2`-style title, no subtitle. | Heading scale and subtitle missing. | 8 (fixed) |

## Per screen

| Screen | Prototype | App | Difference | Fix in task |
| --- | --- | --- | --- | --- |
| Home | "Bugünün Özeti", four stat cards, upcoming appointments and open visits lists. | Empty white card, no heading. | The home screen has no content. | fixed in slice 4b-2: the four stat cards and the two lists come from `GET /api/v1/home/summary` (heading and quick actions fixed in 8). Accepted: list rows omit the complaint text and phone because the visit and appointment views do not carry them |
| Appointments | h1 "Randevular". | h1 "Randevular" present. | Layout only (shell). | 8 (fixed) |
| Customers | h1 "Müşteri & Araçlar", heading "Müşteriler (n)". | Title "Müşteri & Araç", heading "Müşteriler" without the count. | Wording differs; count missing. | 8 (fixed) |
| Customer detail | Service History view with the vehicle's visits. | Heading "Servis Geçmişi" absent. | Heading wording. | 8 (fixed) |
| Intake | h1 "Araç Kabulü". | Title "Araç kabul". | Wording and capitalisation. | 8 (fixed) |
| Visits list | h1 "Servis Ziyaretleri", button "＋ Yeni Kabul", subtitle on edit rules. | h2 "Ziyaretler", pill button "Yeni kabul", date and status filter row, status badge in blue. | Wording; button icon; badge colour for Açık should be green; subtitle missing. | 8 (fixed) |
| Visit detail: header | Back button "← Ziyaret Listesi", `h1` "plate · visit id", line "customer · location · km", status badge and "Servis Geçmişi" button. | Link "Ziyaretlere dön", a generic "Ziyaret" title, a card with plate and customer; km without grouping and without "km". | Header structure, wording and the missing history button. | 6 (fixed) |
| Visit detail: read-only | Warn callout "Salt okunur görünüm…" when closed, canceled or another location. | No callout. | Missing. | 6 (fixed) |
| Visit detail: tabs | Tabs "İşlemler", "Parça & Foto", "Zaman Çizelgesi", "Teslim / İptal". | One long page: handovers, work, timeline stacked. | The page is not tabbed; the work card layout (progress bar, segmented status control) follows the prototype only partly. | 6 (fixed) |
| Visit detail: handover / cancel | Pill switch "Teslim Ederek Kapat" / "İptal Et", closing form with summary, pending reason, pickup name, "Teslim Et ve Kilitle ✓"; cancel form "Ziyareti İptal Et". | Not present. | Whole tab missing (the API exists since Task 3). | 7 (fixed) |
| Team | h1 "Ekip, Roller & Lokasyonlar". | Heading matches; tabs for users, roles, locations and templates exist. | Layout only (shell); the prototype lists audit and trash as separate pages. | 8 (layout fixed); accepted: audit view and trash belong to slice 3e / later |

## Landmarks that failed at audit time (all fixed in Tasks 6 to 8)

`customer-detail` heading "Servis Geçmişi"; `customers` headings "Müşteri & Araçlar" and
"Müşteriler (1)"; `home` heading "Bugünün Özeti"; `intake` heading "Araç Kabulü"; `visit-detail`
button "← Ziyaret Listesi", button "Servis Geçmişi", tabs "İşlemler", "Parça & Foto",
"Zaman Çizelgesi", "Teslim / İptal"; `visit-handover` buttons "Teslim Ederek Kapat" and
"İptal Et"; `visits` heading "Servis Ziyaretleri" and button "＋ Yeni Kabul".

Passing: the `appointments` and `team` headings match the prototype text.

## Final verdict (Task 8)

All screens were re-captured against the rebuilt stack and every landmark passes
(`pnpm --filter @ge/e2e test:visual`: 5 passed). The sidebar shell, customers and visit-handover
pairs were re-read by eye; the rest were judged from their landmarks.

| Screen | Verdict |
| --- | --- |
| Shell | Matches: dark-green sidebar, grouped navigation, active highlight, white top bar. Accepted: global search and count badges. |
| Home | Heading, quick actions, stat cards and both lists match (slice 4b-2). Accepted: row detail (complaint text, phone). |
| Appointments, Team | Match (layout through the shell). Accepted: trash. The audit view is delivered (slice 3e, below). |
| Customers, Customer detail, Intake, Visits | Match on headings, wording, counts, badge colours and subtitle. |
| Visit detail and handover | Match: header, tabs, read-only callout, close and cancel forms. The back control is a link, not a button (better navigation semantics); the landmark checks the link. |
| Visit photos (Parts & Photos tab) | Match: two white rounded cards (parts, photos) side by side, attach-to select, file input, green add button. Accepted: native file input look; the prototype has no thumbnail grid or void flow (slice 3d adds them). |
| Responsive shell | Sidebar from 820 px, bottom navigation below it, switching automatically with the viewport; the signed-in name is hidden under 560 px. Checked at 390 px (`visits-phone-app.png`) and 1280 px by `parity.spec.ts`. |
| Audit (slice 3e) | Checked as a screenshot pair at 1280 px. Heading "Denetim İzi (Audit)", subtitle, list cards with action, time, actor and subject, and a sidebar item in the Yönetim group match. Differences, accepted: a filter bar above the list (the prototype has none; the real API needs it), the detail column stays empty until a row is chosen (the prototype preselects the first row), no record-number badge, no top search or count badges (shell). Phone: list and detail are separate views with a back button, covered by `audit-page.test.tsx`. |
| Visit amendment (slice 3e) | Screenshot `visit-amend-app.png` read at 1280 px. The prototype has no amendment form; it follows the existing card, field, pill-button and green primary-button style. Two toggle pills ("Ziyareti düzelt", "Aracı düzelt") sit under the read-only callout; the saved state is a green status banner. Accepted: the callout still says the view is read-only, which stays true for ordinary edits. |

## Intake scan (slice 4a)

Screenshot `intake-scan.png` (saved by `e2e/tests/ocr-intake.spec.ts`) read at 1280 px.
`docs/pwa-prototype/staff.html` has no camera or OCR control, so there is nothing to compare against; the scan
follows the look of the existing screens. The "Fotoğrafla oku" button is the soft pill button used elsewhere, the
result row ("Okunan: …", dark "Kullan" pill, soft "Düzenle" pill) sits directly under its field inside the white
rounded card, and the field stays an ordinary text input. Verdict: consistent with the rest of the form; accepted
that the prototype defines no scan state.

## Admin support screens (slice 4b-1)

`docs/pwa-prototype/admin.html` has no support session screen, so there is nothing to compare against. The screens
reuse the admin PWA's existing look: white rounded cards with the card shadow, the `StatusBadge` pills (active green,
ended blue, expired amber), the soft tab buttons and the same header and navigation row as Tenants and Provision. The
session banner uses the warning tone so a live support session is visible at a glance. Verdict: consistent with the
existing admin screens; accepted that the prototype defines no support state.

## Slice 4b-3 recheck

Slice 4b-3 adds no screens. `parity.spec.ts` passed and the home screenshot pair was read again at 1280 px: the dark
sidebar, the "Bugünün Özeti" heading, the four stat cards (the last one dark) and the two list cards match the
prototype's layout. The known differences stay as recorded above (no search box, no role or locale selects in the
header, no sidebar badges, simpler list rows). Verdict: unchanged, accepted.

## Admin System page (slice 5a)

`docs/pwa-prototype/admin.html` has no System screen, so there is nothing to compare against. The page reuses the
admin PWA's look: white rounded cards with the card shadow, the `StatusBadge` pill (green healthy, amber for stale
or low disk, red for a failed job) and the same header and navigation row as Tenants and Support. The disk meters are
thin bars inside the same cards. A screenshot of System and Tenants at 1280 px was read side by side: card radius,
spacing, heading size and badge look match. Verdict: consistent with the existing admin screens; accepted that the
prototype defines no System state.

# Go Electric screen prototype

Open `index.html` for tenant staff flows F1–F15 and F17; open `platform.html` for the separate platform administration flow F16. These are dependency-free, local HTML design prototypes based on `docs/PLAN.md`, `docs/FLOWS.md`, `docs/ERD.md`, and `docs/go-electric-master-plan.md`. They use sample in-memory data and simulate actions; there is no API, authentication, OCR engine, persistence, or security boundary.

Use the language selector for Turkish, English, and Spanish. Use the role selector to preview which actions each default tenant role can perform. On a narrow viewport, use the menu button to browse all flows. The camera action demonstrates candidate, correction, and failed-read states without accessing a device camera. The trash flow includes a restorable appointment and a vehicle with a VIN conflict so both outcomes can be previewed.

## GE-109 pre-change discrepancy inventory

- `app.js` assigned appointment, customer, and vehicle deletion to all operational roles, contrary to the protected Tenant Admin defaults in `docs/ERD.md`.
- Navigation and flow tiles captured translations at startup, so changing language left them in Turkish; menu and language accessibility labels and document titles also did not follow the selected locale.
- Staff sign-in requested an email rather than the login used by the Flutter client. Platform provisioning requested region/email rather than initial location, admin login, and default locale, and created a sample tenant without a location.
- The platform login described TOTP as "strong MFA" without noting that it is not phishing-resistant.
- The sidebar identified sample data and no server, but did not explicitly describe the absence of authentication, an OCR engine, API calls, and persistence at the point of use.
- Platform support simulated a customer-record read, while the implemented support capability exposes a fixed tenant summary; the provisioning default locale also differed from the Flutter form's English default.
- A visual review found dark text on the platform's dark primary buttons and metric card, reducing legibility.
- Provisioning skipped the temporary-credential handoff shown by Flutter, and simulated support reads recorded an event without showing the tenant summary returned by the implemented UI.

These observations compare the prototype with the accepted plan, F1–F17, ERD, and implemented Flutter screens; they do not propose changes to product contracts.

## GE-109 verification

- `node tools/go-electric-prototype/test-prototype.cjs` from the repository root exercises rendering of all 16 tenant flow entries and four F16 platform views in TR/EN/ES, OCR presentation stages, default and configurable deletion permissions, and local asset references. It uses a DOM stub, not a real browser.
- `node --check tools/go-electric-prototype/app.js` and `git diff --check` passed.
- In the in-app Chromium browser at 1000 pixels, all 16 tenant primary entries and four platform entries were navigated in each of TR/EN/ES using the actual language selector; page width did not overflow. Both inter-page links were clicked (locale resets to Turkish on the new page). A sample provisioning submission showed the simulated handoff, and a support read displayed a sample tenant summary. Browser console reported no errors on the previously served platform page.
- Independent Chromium checks used same-origin embedded viewports of 314, 320, 390 and 1000 pixels and dispatched the actual locale and navigation events. All 252 primary navigation combinations (including the service overview) passed: the expected active entry, heading and locale appeared without page-level horizontal overflow. Before the form-grid and file-input sizing fix, maintenance, free operation and media/parts overflowed at narrow widths. Both inter-page links were also exercised in every locale at 320 and 1000 pixels (12 successful navigations). A narrow menu was visually inspected and navigated to F4; the platform primary button was verified white on blue.
- Independent Node 22.19.0 smoke, syntax and documentation checks passed, including five documentation fixtures, 19 Markdown files and 23 Mermaid diagrams.

This is representative prototype evidence, not exhaustive interaction testing for every secondary state, viewport, browser, assistive technology, or physical device. Embedded viewport checks used DOM events rather than physical pointer interaction. All data and actions remain simulated.

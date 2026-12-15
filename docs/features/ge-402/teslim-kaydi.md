# GE-402 — delivery record

[Issue #43](https://github.com/yildizib/go-car-auto-service/issues/43) | [Plan](plan.md) | [Tasks](tasks.md) | [Historical ledger](../../TASKS-HISTORY.md#ge-402--package-clients-and-validate-end-to-end-screens)

## Android package baseline — 2026-12-15

- Fetched `develop` and package source: `70065b802e7a3b8ccd9495d64de6b117b9b7de95` (GE-401 merged). Dependencies GE-108, GE-109 and GE-401 are closed.
- Flutter 3.50.1: `flutter pub get --enforce-lockfile` and `flutter build apk --debug --no-pub` passed. Artifact: `client/build/app/outputs/flutter-apk/app-debug.apk`. SHA-256: `4226812b59fb4f2c57ef34d988d44a17af506d8d4ac2eabc3ae6e6e3893f8c19`.
- Android `apksigner verify --print-certs` confirmed the Android Debug certificate. This is an internal verification APK; release signing and distribution have not been verified.
- Pixel_10a emulator, Android 17 / API 37: `adb install -r` succeeded, `adb shell am start -W` reported a successful cold launch of `MainActivity`, and `pidof` confirmed the app process. The workflow results are recorded below.
- Desktop and Apple targets are deferred. Physical Android camera acceptance belongs to [GE-405 / #123](https://github.com/yildizib/go-car-auto-service/issues/123).

## Android OCR emulator verification — 2026-12-15

On the same merged source, the Pixel_10a emulator (Android 17 / API 37) ran the app's native ML Kit method channel on synthetic PNG inputs. Staff used the production intake confirmation dialog; the smoke submitted the intake with the real client transport over `adb reverse` to a local NestJS fixture backed by disposable PostgreSQL 16.10.

| Scenario | Confirmation dialog | Persisted intake and provenance |
| --- | --- | --- |
| OCR success | `12345` was suggested and accepted unchanged. | Odometer `12345`, candidate `12345`, decision `confirmed`. |
| OCR correction | `12345` was suggested and edited to `12346`. | Odometer `12346`, candidate `12345`, decision `corrected`. |
| No value read | A blank PNG produced no candidate. The dialog showed the manual-entry prompt and accepted `12347`. | Odometer `12347`, candidate `NULL`, decision `manual`. |

`flutter analyze --no-pub integration_test/intake_ocr_smoke_test.dart` passed. `flutter test --no-pub -d emulator-5572 integration_test/intake_ocr_smoke_test.dart` ran inside the disposable PostgreSQL integration fixture: **3/3 Android scenarios and 1/1 PostgreSQL fixture passed on each of two runs**. The PostgreSQL assertion matched the authenticated actor and a private same-visit PNG asset for all three records. The camera sensor and Android camera permission prompt were outside this synthetic-input run.

## Manual intake through delivery — 2026-12-15

On `70065b802e7a3b8ccd9495d64de6b117b9b7de95`, the Pixel_10a emulator (Android 17 / API 37) used the production intake and visit screens over real HTTP via `adb reverse` to NestJS and disposable PostgreSQL 16.10. The test searched for and selected the seeded customer and vehicle, entered a complaint, odometer `45123` and drop-off contact by hand, reviewed the intake, and opened a visit with no appointment or OCR record. From the opened visit it saved the free operation `Brake inspection`, reviewed the result and pickup person, and confirmed delivery. The `Closed` screen still displayed the work and pickup record; edit, add-operation and close controls were absent.

`flutter analyze --no-pub integration_test/manual_delivery_smoke_test.dart` passed. `flutter test --no-pub -d emulator-5572 integration_test/manual_delivery_smoke_test.dart` ran inside the disposable PostgreSQL fixture: **1/1 Android scenario and 1/1 PostgreSQL fixture passed on each of two runs**. PostgreSQL verified the closed visit, odometer, result summary, saved operation, drop-off and pickup people, authenticated actor/staff identity, and equality of the paired UTC timestamps. It recorded five audit rows in three HTTP request groups: intake and drop-off together, operation separately, and closure and pickup together.

## Android staff and Tenant Admin permissions — 2026-12-15

The Pixel_10a emulator (Android 17 / API 37) signed in as two fixture users through the real staff session endpoint, selected the tenant and location, and loaded effective permissions over HTTP from NestJS with disposable PostgreSQL 16.10. The staff fixture used the default Reception grants. The production screens showed edit controls for Reception and withheld role creation and pickup closure; Tenant Admin used the Roles and Visit screens to create a role and close a separate visit.

| Actor | Allowed | Rejected |
| --- | --- | --- |
| Reception | Visit detail and complaint edit: `200` each. | Role creation and visit closure: `403` each. |
| Tenant Admin | Role creation and pickup closure: `200` each. | Other tenant’s role list: `403`. Deactivation of the protected Tenant Admin role: `409`. |

`flutter analyze --no-pub integration_test/permissions_smoke_test.dart` passed. `flutter test --no-pub -d emulator-5572 integration_test/permissions_smoke_test.dart` ran through the disposable PostgreSQL fixture: **2/2 Android scenarios and 1/1 PostgreSQL fixture passed on each of two runs**. PostgreSQL showed the Reception visit still open with only the permitted edit and no pickup; the administrator visit was closed with its pickup. Only the allowed role was created, and the protected role retained its active status and version. The successful writes produced four actor-matched audit rows; the four denied request IDs produced zero.

## Android localization, narrow layout and accessibility — 2026-12-15

Representative app screens ran in Turkish, English and Spanish on the same merged source, using the Pixel_10a emulator (Android 17 / API 37). `adb shell wm size 640x1136` and `adb shell wm density 320` gave a nominal 320 × 568 dp display. The suites exercised staff sign-in, customer and vehicle forms, appointment detail, intake review/confirmation, visit labels and administration/users; they also checked that user-entered data remained untranslated.

- In all three locales, keyboard traversal and live-region errors were verified. A separate narrow sign-in case per locale verified 200% text, reachable controls, the localized semantic label and Flutter's Android minimum tap-target and labeled-control guidelines.
- The English sign-in screen passed Flutter's automated text contrast guideline. The representative mobile workflow could advance at 200% text and announce the next step through a live region.
- `flutter analyze --no-pub integration_test/locale_accessibility_smoke_test.dart` passed. The emulator run used `flutter test --no-pub -d emulator-5572 --reporter expanded --name '320|narrow|visit screen is localized|text meets automated contrast|large text on mobile|live region|localized and announced' integration_test/locale_accessibility_smoke_test.dart`. **32/32 passed in each of two runs**, with the same cases and no missed taps or Flutter test exceptions. The disposable harness waited for native route snapshots to become hit-testable; tracked application code and host test assertions were unchanged.
- This automated smoke does not establish TalkBack behavior, comprehensive contrast across all screens, or physical-device results.

## Delivery gates


The APK and emulator evidence apply to a candidate only if its `client` and `server` Git trees match the tested `develop` source. The tested tree IDs are `02ea4f99163ac9389ba2001cd85e926cb3ea2286` (`client`) and `6bcb24db4625cde56a02fa7ae259016b13a2f378` (`server`).

Record the fixed candidate and fetched base SHAs, sequential Reviewer/Architect and Tester findings, clean-checkout CI results, QA assessment and PO acceptance with [issue #43](https://github.com/yildizib/go-car-auto-service/issues/43) and its PR. Failed or missing applicable gates block the PR; revalidate if the head or base changes. See [Workflow](../../WORKFLOW.md).

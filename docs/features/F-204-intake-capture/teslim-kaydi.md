# GE-204 — delivery record

[Issue #28](https://github.com/yildizib/go-car-auto-service/issues/28) | [Plan](plan.md) | [Tasks](tasks.md) | [Historical ledger](../../TASKS-HISTORY.md#ge-204--deliver-plate-vin-and-odometer-capture)

### Capture and confirmation

Started from `e25287187a79978b868ce7f31124c128e4b98265`, the verified GE-309 merge. Plate, VIN and odometer camera capture uses Android's camera activity and bundled on-device text recognition. The preview requires explicit confirmation or correction. A failed read leaves manual entry available. The selected vehicle and entered odometer are rechecked at intake review; an absent VIN is permitted and shown as a warning. The source image remains local until the user confirms the intake.

The [capture confirmation API](../../API-CONTRACT.md#intake-capture-confirmation) records provenance against an existing authorized visit and a live private intake image link, when present. An exact retry keeps the original row and audit event. An image from another visit, a mismatching value or an invalid odometer cannot be confirmed. Android retries pending provenance and private uploads without recreating the saved visit.

### Evidence and outstanding gate

- Restricted PostgreSQL: 302 tests passed across 48 integration suites after the production bootstrap assertion was updated for the nullable VIN. The HTTP fixture verifies explicit confirmation, correction, foreign plates, absent VIN, out-of-scope images and locations, concurrent replay, invalid odometer and single trigger audit. Server production build, formatting, lint and 173 unit tests passed.
- Flutter: 287 tests passed, including camera resume with unchanged, revoked or mismatched location access. The draft survives a successful scope check; a failed check clears the draft and suppresses the camera result. Tests also cover the failed-read/manual dialog, no write before intake confirmation, mismatched values and same-image retry without duplicating the visit. Dart formatting, Flutter analysis, layer boundaries (including six checker tests) and the Android debug APK build passed.
- On an Android 17 Pixel 10a emulator, the native OCR channel read `12345` from a synthetic PNG. Correcting it to `12346` through the intake controller resulted in a real HTTP upload and capture confirmation. PostgreSQL verified the saved odometer, candidate, correction, actor and the source PNG on the same visit. The disposable database was removed. This verifies the OCR implementation and API integration; no physical camera was used.
- The owner split physical-device testing into [GE-405 / #123](https://github.com/yildizib/go-car-auto-service/issues/123), scheduled after GE-404. Physical capture, confirmation/correction, denied permission and failed-read fallback remain unverified on hardware. They do not gate GE-204.

Reviewer, Tester, CI and QA are sequential passes by the same OpenCode executor. The local checks above are preliminary; fixed-candidate CI and QA acceptance are outstanding.

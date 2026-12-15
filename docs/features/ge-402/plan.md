# GE-402 — Package clients and validate end-to-end screens

Planned work: [issue #43](https://github.com/yildizib/go-car-auto-service/issues/43); [ledger](../../TASKS.md#ge-402--package-clients-and-validate-end-to-end-screens); [historical scope](../../TASKS-HISTORY.md#ge-402--package-clients-and-validate-end-to-end-screens). No implementation or acceptance is implied.

## Scope and acceptance

- [ ] Build and validate the private Android APK. Defer all desktop and Apple packages until explicitly resumed.
- [ ] On Android emulator, verify OCR success, correction and failure using controlled inputs; manual intake through delivery; staff and tenant admin permissions; all three locales; and responsive/accessibility behavior. Retain server-side platform MFA and support checks.
- Physical Android camera acceptance is tracked separately in [GE-405 / #123](https://github.com/yildizib/go-car-auto-service/issues/123) after GE-404. Emulator input does not satisfy that gate.
- [ ] Keep signing credentials out of the repository and record target-specific limitations rather than claiming unsupported builds passed.
- [ ] Record shared source checks, the Android build and Android device results.

## Dependencies

GE-108, GE-109, GE-401. Dependency PRs must merge before this work can merge. Flows: F1–F17. Follow [product plan](../../PLAN.md), [flows](../../FLOWS.md), [ERD](../../ERD.md), and [quality profile](../../quality-profile.md).

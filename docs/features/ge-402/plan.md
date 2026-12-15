# GE-402 — Package clients and validate end-to-end screens

Planned work: [issue #43](https://github.com/yildizib/go-car-auto-service/issues/43); [ledger](../../TASKS.md#ge-402--package-clients-and-validate-end-to-end-screens); [historical scope](../../TASKS-HISTORY.md#ge-402--package-clients-and-validate-end-to-end-screens). No implementation or acceptance is implied.

## Scope and acceptance

- [ ] Build and validate the private Android APK first, then Windows and Linux service and separate platform desktop packages. Defer macOS packaging and iOS/iPadOS pilot planning until explicitly resumed.
- [ ] Run actual Android camera/OCR success/correction/failure, intake-to-delivery, staff/admin permissions, three locales, desktop manual intake, platform MFA/support, and responsive/accessibility smoke tests.
- [ ] Keep signing credentials out of the repository and record target-specific limitations rather than claiming unsupported builds passed.
- [ ] Acceptance: each affected target's format/analyze/test/build gate and device/desktop smoke result is recorded.

## Dependencies

GE-108, GE-109, GE-401. Dependency PRs must merge before this work can merge. Flows: F1–F17. Follow [product plan](../../PLAN.md), [flows](../../FLOWS.md), [ERD](../../ERD.md), and [quality profile](../../quality-profile.md).

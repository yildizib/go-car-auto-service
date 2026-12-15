# GE-402 — delivery tasks

Issue-declared dependencies: GE-108, GE-109, GE-401. All rows remain pending; coordinate shared files and contracts before parallel implementation.

| ID | Scope and observable acceptance | Depends on | Status |
| --- | --- | --- | --- |
| T1 | Build and validate the private Android APK first, then Windows and Linux service and separate platform desktop packages. Defer macOS packaging and iOS/iPadOS pilot planning until explicitly resumed. | GE-108, GE-109, GE-401 | Pending |
| T2 | Run actual Android camera/OCR success/correction/failure, intake-to-delivery, staff/admin permissions, three locales, desktop manual intake, platform MFA/support, and responsive/accessibility smoke tests. | GE-108, GE-109, GE-401 | Pending |
| T3 | Keep signing credentials out of the repository and record target-specific limitations rather than claiming unsupported builds passed. | GE-108, GE-109, GE-401 | Pending |
| T4 | Acceptance: each affected target's format/analyze/test/build gate and device/desktop smoke result is recorded. | GE-108, GE-109, GE-401 | Pending |

Validation and delivery evidence belong in [delivery record](teslim-kaydi.md); follow the current [quality profile](../../quality-profile.md).

# GE-402 — delivery tasks

Issue-declared dependencies: GE-108, GE-109, GE-401. All rows remain pending; coordinate shared files and contracts before parallel implementation.

| ID | Scope and observable acceptance | Depends on | Status |
| --- | --- | --- | --- |
| T1 | Build and validate the private Android APK. Defer all desktop and Apple packages until explicitly resumed. | GE-108, GE-109, GE-401 | Pending |
| T2 | In the Android emulator, verify controlled OCR success, correction and failure; manual intake through delivery; staff and tenant admin permissions; three locales; and responsive/accessibility behavior. Retain server-side platform MFA and support evidence. Physical Android camera testing is GE-405. | GE-108, GE-109, GE-401 | Pending |
| T3 | Keep signing credentials out of the repository and record target-specific limitations rather than claiming unsupported builds passed. | GE-108, GE-109, GE-401 | Pending |
| T4 | Record shared source checks, the Android build and Android device results. | GE-108, GE-109, GE-401 | Pending |

Validation and delivery evidence belong in [delivery record](teslim-kaydi.md); follow the current [quality profile](../../quality-profile.md).

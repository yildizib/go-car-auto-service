# Flutter client foundation

The client uses Flutter 3.50.1 and Dart 3.14.0. `client/` contains one Dart
source tree and service runners for Android, iOS, macOS, Windows, and Linux.
`client/platform/` is a distinct desktop package and entry point for platform
administration. The two packages have separate desktop identifiers.

The application dependency direction is `core -> facade -> service ->
ui_service -> ui`. UI code imports UI services only; it cannot access facades
or services directly. `client/tool/check_boundaries.py` checks the Dart library
directives in these layers and the entry points. The composition root wires
the layers. Future feature code must preserve this boundary.

The service package has a staff sign-in and forced-password-change screen,
HTTP transport, and operating-system protected token store. Set
`GO_ELECTRIC_API_BASE_URL` with `--dart-define` to a trusted HTTPS origin when
building or running it. For local loopback development only, also set
`GO_ELECTRIC_ALLOW_HTTP_LOOPBACK=true`; the transport rejects non-loopback
plain HTTP and all credential-bearing redirects. Without an API origin, the
service package shows an unavailable sign-in state. Tenant/location selection
is a later issue, so a signed-in staff identity has no business context yet.
The platform package implements separate password/TOTP sign-in when
`GO_ELECTRIC_PLATFORM_API_BASE_URL` is configured; a staff session cannot
authenticate it. Platform tenant provisioning and support screens remain
future work.
The guarded appointment and intake routes demonstrate mobile step navigation
and desktop panels, but they display unavailable states and do not create or
store product records. The HTML prototype is a layout and flow reference.

## Local checks

From `client/`, run:

```sh
flutter pub get --enforce-lockfile
dart format --output=none --set-exit-if-changed lib test platform/lib
flutter analyze --no-pub
flutter test --no-pub
python3 tool/check_boundaries.py
python3 tool/test_boundaries.py
```

From `client/platform/`, run `flutter pub get --enforce-lockfile` and
`flutter analyze --no-pub` for shared source compatibility. Android is the only
active target. Local CI runs the Android debug APK build alongside format,
analysis, widget and boundary tests. Defer Windows, Linux, macOS, iOS and
iPadOS client work until explicitly resumed.

Flutter 3.50.1 uses the Flutter team's `material_ui` package for Material
widgets as described in the [Material UI migration guide](https://docs.flutter.dev/release/breaking-changes/material-ui-and-cupertino-ui).

## Verification limits

The staff sign-in change passes local Flutter analysis, 17 tests, six boundary
regression tests, and both macOS debug builds. Android, iOS, Linux, and
Windows local builds and physical-device smoke tests remain unverified for that
historical change. Follow the current [workflow](WORKFLOW.md) for Android
builds and mobile smoke tests before opening a PR. Linux secure storage needs
libsecret and a running Secret Service; real operating-system Keychain/Secret
Service behavior needs device validation. TR/ES sign-in text is planned in the
localization issue. Side-by-side desktop installation remains unverified.

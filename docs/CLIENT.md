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

Both packages start signed out because real authentication and API transport
are later issues. A tenant session cannot authenticate the platform package.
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
`flutter analyze --no-pub`. Build each applicable platform target on a
supported host. The client CI builds an Android debug APK and both macOS
desktop packages, in addition to format, analysis, widget, and boundary tests.

Flutter 3.50.1 uses the Flutter team's `material_ui` package for Material
widgets as described in the [Material UI migration guide](https://docs.flutter.dev/release/breaking-changes/material-ui-and-cupertino-ui).

## Verification limits

Both packages pass analysis; nine widget tests and five boundary regression
tests pass. The hosted PR CI built an Android debug APK and both macOS desktop
packages. A local macOS build was attempted, but Xcode tried to write build
logs outside the project-only sandbox. Android, iOS, Linux, and Windows local
builds and physical-device smoke tests have not been verified. Side-by-side
installation of the service and platform desktop packages also remains
unverified.

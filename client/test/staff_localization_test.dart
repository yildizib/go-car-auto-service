import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:go_electric_client/facade/staff_auth_facade.dart';
import 'package:go_electric_client/facade/staff_secure_store.dart';
import 'package:go_electric_client/service/staff_auth_service.dart';
import 'package:go_electric_client/ui/staff_auth_screen.dart';
import 'package:go_electric_client/ui_service/staff_auth_controller.dart';

import 'staff_auth_test.dart' as fixtures;

void main() {
  for (final entry in {
    'en': 'Staff sign in',
    'tr': 'Personel girişi',
    'es': 'Inicio de sesión del personal',
  }.entries) {
    for (final size in [const Size(320, 568), const Size(1280, 800)]) {
      testWidgets('${entry.key} staff login at $size', (tester) async {
        tester.view.physicalSize = size;
        tester.view.devicePixelRatio = 1;
        addTearDown(tester.view.resetPhysicalSize);
        addTearDown(tester.view.resetDevicePixelRatio);
        final controller = StaffAuthController(
          StaffAuthService(
            StaffAuthFacade(
              fixtures.FakeTransport(),
              SecureStaffCredentialStore(fixtures.MemoryBackend()),
            ),
          ),
        );
        await tester.pumpWidget(
          MaterialApp(
            locale: Locale(entry.key),
            supportedLocales: const [Locale('en'), Locale('tr'), Locale('es')],
            localizationsDelegates: GlobalMaterialLocalizations.delegates,
            home: StaffAuthScreen(controller: controller),
          ),
        );
        expect(find.text(entry.value), findsOneWidget);
        await tester.enterText(
          find.byType(TextField).first,
          'İsim sin traducir',
        );
        expect(find.text('İsim sin traducir'), findsOneWidget);
        expect(tester.takeException(), isNull);
        await tester.pumpWidget(const SizedBox());
        controller.dispose();
      });
    }
  }
}

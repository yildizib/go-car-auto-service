import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:go_electric_client/core/context.dart';
import 'package:go_electric_client/facade/platform_auth_facade.dart';
import 'package:go_electric_client/facade/platform_tenants_facade.dart';
import 'package:go_electric_client/service/platform_tenants_service.dart';
import 'package:go_electric_client/service/session_service.dart';
import 'package:go_electric_client/ui/platform_auth/platform_support_screen.dart';
import 'package:go_electric_client/ui/platform_auth/platform_tenants_screen.dart';
import 'package:go_electric_client/ui/shell.dart';
import 'package:go_electric_client/ui_service/platform_tenants_controller.dart';
import 'package:go_electric_client/ui_service/shell_controller.dart';
import 'platform_support_test.dart' as support;
import 'platform_tenants_test.dart' as directory;
import 'shell_test.dart' as shell;

Widget localized(String language, Widget child) => MaterialApp(
      locale: Locale(language),
      supportedLocales: const [Locale('en'), Locale('tr'), Locale('es')],
      localizationsDelegates: GlobalMaterialLocalizations.delegates,
      home: child,
    );

void main() {
  final labels = {
    'en': [
      'Tenants',
      'Active',
      'Read-only support',
      'Customers',
      'Access forbidden.'
    ],
    'tr': [
      'İşletmeler',
      'Aktif',
      'Salt okunur destek',
      'Müşteriler',
      'Erişim engellendi.'
    ],
    'es': [
      'Empresas',
      'Activo',
      'Soporte de solo lectura',
      'Clientes',
      'Acceso denegado.'
    ],
  };
  for (final entry in labels.entries) {
    for (final width in [320.0, 1200.0]) {
      testWidgets('${entry.key} platform and home at $width', (tester) async {
        tester.view.physicalSize = Size(width, 800);
        tester.view.devicePixelRatio = 1;
        addTearDown(tester.view.resetPhysicalSize);
        addTearDown(tester.view.resetDevicePixelRatio);
        final directoryController = PlatformTenantsController(
            PlatformTenantsService(PlatformTenantsFacade(
                PlatformAuthFacade(directory.Transport(), directory.Store()))),
            onSessionExpired: () async {});
        await tester.pumpWidget(localized(
            entry.key,
            Scaffold(
                body: PlatformTenantsScreen(
                    controller: directoryController, showSupport: true))));
        await tester.pumpAndSettle();
        expect(find.text(entry.value[0]), findsOneWidget);
        expect(find.text('Garage'), findsOneWidget);
        expect(find.text(entry.value[1]), findsOneWidget);
        final supportController = support.controller(support.FakeTransport());
        await tester.pumpWidget(localized(
            entry.key, PlatformSupportScreen(controller: supportController)));
        await tester.pumpAndSettle();
        expect(find.text(entry.value[2]), findsOneWidget);
        await tester.scrollUntilVisible(
            find.textContaining('Investigation'), 200,
            scrollable: find.byType(Scrollable).first);
        expect(find.textContaining('Investigation'), findsOneWidget);
        final home = ShellController.service(SessionService(shell.TestSession(
            const ActiveContext(tenant: 'Garage', location: 'Workshop'))));
        await home.load();
        await tester.pumpWidget(localized(entry.key, Shell(controller: home)));
        expect(find.text(entry.value[3]), findsOneWidget);
        expect(find.textContaining('Garage'), findsOneWidget);
        home.state = ShellState.forbidden;
        await tester.pumpWidget(localized(entry.key, Shell(controller: home)));
        expect(find.text(entry.value[4]), findsOneWidget);
        expect(tester.takeException(), isNull);
        await tester.pumpWidget(const SizedBox());
        directoryController.dispose();
        supportController.dispose();
        home.dispose();
      });
    }
  }
}

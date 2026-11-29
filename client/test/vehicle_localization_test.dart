import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:go_electric_client/service/staff_context_service.dart';
import 'package:go_electric_client/ui/vehicle_screen.dart';
import 'package:go_electric_client/ui_service/staff_context_controller.dart';
import 'package:go_electric_client/ui_service/vehicle_controller.dart';

import 'vehicle_screen_test.dart' show FakeContext, FakeCustomers, FakeVehicles;

void main() {
  final locales = {
    'en': (
      'Vehicles',
      'New vehicle',
      'Plate (free text)',
      'Save vehicle',
      'Enter a plate and select a customer',
      'Customer 4 (current)'
    ),
    'tr': (
      'Araçlar',
      'Yeni araç',
      'Plaka (serbest metin)',
      'Aracı kaydet',
      'Plaka girin ve müşteri seçin',
      'Müşteri 4 (mevcut)'
    ),
    'es': (
      'Vehículos',
      'Nuevo vehículo',
      'Matrícula (texto libre)',
      'Guardar vehículo',
      'Introduzca una matrícula y seleccione un cliente',
      'Cliente 4 (actual)'
    ),
  };
  for (final entry in locales.entries) {
    testWidgets('${entry.key} vehicle detail and form on a narrow screen',
        (tester) async {
      await tester.binding.setSurfaceSize(const Size(320, 568));
      addTearDown(() => tester.binding.setSurfaceSize(null));
      final context = StaffContextController(FakeContext());
      context.selection = const ContextSelection(
          ContextOption('1', 'Tenant'), ContextOption('2', 'Location'));
      final controller =
          VehicleController(FakeVehicles(), FakeCustomers(), context);
      final t = entry.value;
      await tester.pumpWidget(MaterialApp(
        locale: Locale(entry.key),
        supportedLocales: const [Locale('en'), Locale('tr'), Locale('es')],
        localizationsDelegates: GlobalMaterialLocalizations.delegates,
        home: VehicleScreen(controller: controller),
      ));
      await tester.pumpAndSettle();
      expect(find.text(t.$1), findsOneWidget);
      expect(find.text('GB / A-12'), findsOneWidget);
      await tester.tap(find.text('GB / A-12'));
      await tester.pumpAndSettle();
      expect(find.text(t.$6), findsOneWidget);
      await tester.pumpWidget(const SizedBox());
      controller.dispose();
      context.dispose();
    });
    testWidgets('${entry.key} validation is localized', (tester) async {
      await tester.binding.setSurfaceSize(const Size(320, 568));
      addTearDown(() => tester.binding.setSurfaceSize(null));
      final context = StaffContextController(FakeContext());
      context.selection = const ContextSelection(
          ContextOption('1', 'Tenant'), ContextOption('2', 'Location'));
      final controller =
          VehicleController(FakeVehicles(), FakeCustomers(), context);
      final t = entry.value;
      await tester.pumpWidget(MaterialApp(
        locale: Locale(entry.key),
        supportedLocales: const [Locale('en'), Locale('tr'), Locale('es')],
        localizationsDelegates: GlobalMaterialLocalizations.delegates,
        home: VehicleScreen(controller: controller),
      ));
      await tester.pumpAndSettle();
      await tester.tap(find.text(t.$2));
      await tester.pumpAndSettle();
      expect(find.widgetWithText(TextField, t.$3), findsOneWidget);
      await tester.ensureVisible(find.text(t.$4));
      await tester.tap(find.text(t.$4));
      await tester.pump();
      expect(find.text(t.$5), findsOneWidget);
      expect(tester.takeException(), isNull);
      await tester.pumpWidget(const SizedBox());
      controller.dispose();
      context.dispose();
    });
  }
  testWidgets('visible vehicle errors update with locale and are live',
      (tester) async {
    final context = StaffContextController(FakeContext());
    context.selection = const ContextSelection(
        ContextOption('1', 'Tenant'), ContextOption('2', 'Location'));
    final service = FakeVehicles()..searchFailure = 403;
    final controller = VehicleController(service, FakeCustomers(), context);
    Widget screen(String locale) => MaterialApp(
          locale: Locale(locale),
          supportedLocales: const [Locale('en'), Locale('tr'), Locale('es')],
          localizationsDelegates: GlobalMaterialLocalizations.delegates,
          home: VehicleScreen(controller: controller),
        );
    await tester.pumpWidget(screen('en'));
    await tester.pumpAndSettle();
    expect(find.text('Access forbidden'), findsOneWidget);
    await tester.pumpWidget(screen('es'));
    await tester.pumpAndSettle();
    final error = find.text('Acceso denegado');
    expect(error, findsOneWidget);
    expect(
      find.ancestor(
        of: error,
        matching: find.byWidgetPredicate((widget) =>
            widget is Semantics && widget.properties.liveRegion == true),
      ),
      findsWidgets,
    );
    await tester.pumpWidget(const SizedBox());
    controller.dispose();
    context.dispose();
  });
}

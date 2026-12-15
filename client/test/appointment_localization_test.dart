import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:go_electric_client/service/staff_context_service.dart';
import 'package:go_electric_client/ui/appointment_screen.dart';
import 'package:go_electric_client/ui_service/appointment_controller.dart';
import 'package:go_electric_client/ui_service/staff_context_controller.dart';

import 'appointment_test.dart'
    show FakeAppointments, FakeContext, FakeCustomers, FakeVehicles;

void main() {
  testWidgets('displays the server UTC instant in the device time zone',
      (tester) async {
    const expectedLocalTime =
        String.fromEnvironment('EXPECTED_APPOINTMENT_LOCAL_TIME');
    final utc = DateTime.utc(2026, 11, 26, 8, 30, 0, 123, 456);
    final localTime = expectedLocalTime.isEmpty
        ? DateTime.fromMicrosecondsSinceEpoch(utc.microsecondsSinceEpoch)
            .toString()
        : expectedLocalTime;
    final context = StaffContextController(FakeContext())
      ..selection = const ContextSelection(
          ContextOption('1', 'Tenant'), ContextOption('2', 'Location'));
    final controller = AppointmentController(
        FakeAppointments(), FakeCustomers(), FakeVehicles(), context);
    addTearDown(context.dispose);
    addTearDown(controller.dispose);
    await tester.pumpWidget(MaterialApp(
      locale: const Locale('en'),
      home: AppointmentScreen(controller: controller),
    ));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Alex'));
    await tester.pumpAndSettle();
    expect(find.text('Scheduled locally: $localTime'), findsOneWidget);
    await tester.pumpWidget(const SizedBox());
  });

  final languages = {
    'en': (
      'Appointments',
      'Edit appointment',
      'Save appointment',
      'Enter required fields and an offset-bearing time with seconds',
      'Scheduled locally',
      'Status: Cancelled'
    ),
    'tr': (
      'Randevular',
      'Randevuyu düzenle',
      'Randevuyu kaydet',
      'Zorunlu alanları ve saniye ile UTC farkı içeren zamanı girin',
      'Yerel randevu zamanı',
      'Durum: İptal edildi'
    ),
    'es': (
      'Citas',
      'Editar cita',
      'Guardar cita',
      'Complete los campos y una hora con segundos y desplazamiento UTC',
      'Hora local programada',
      'Estado: Cancelada'
    ),
  };
  for (final entry in languages.entries) {
    testWidgets('${entry.key}: narrow detail, offset edit and validation',
        (tester) async {
      await tester.binding.setSurfaceSize(const Size(320, 568));
      addTearDown(() => tester.binding.setSurfaceSize(null));
      final context = StaffContextController(FakeContext());
      context.selection = const ContextSelection(
          ContextOption('1', 'Tenant'), ContextOption('2', 'Location'));
      final service = FakeAppointments()..contactName = 'İpek García';
      final controller = AppointmentController(
          service, FakeCustomers(), FakeVehicles(), context);
      final t = entry.value;
      await tester.pumpWidget(MaterialApp(
        locale: Locale(entry.key),
        supportedLocales: const [Locale('en'), Locale('tr'), Locale('es')],
        localizationsDelegates: GlobalMaterialLocalizations.delegates,
        home: AppointmentScreen(controller: controller),
      ));
      await tester.pumpAndSettle();
      expect(find.text(t.$1), findsOneWidget);
      await tester.tap(find.text('İpek García'));
      await tester.pumpAndSettle();
      final local = DateTime.parse('2026-11-26T08:30:00.123456Z').toLocal();
      expect(find.text('${t.$5}: $local'), findsOneWidget);
      expect(find.text('Service'), findsOneWidget);
      await tester.tap(find.text(t.$2));
      await tester.pumpAndSettle();
      final field = find.byWidgetPredicate((widget) =>
          widget is TextField &&
          widget.controller?.text == '2026-11-26T08:30:00.123456Z');
      expect(field, findsOneWidget);
      await tester.enterText(field, '2026-11-26T11:30:00');
      await tester.ensureVisible(find.text(t.$3));
      await tester.tap(find.text(t.$3));
      await tester.pump();
      expect(find.text(t.$4), findsOneWidget);
      expect(service.written, isNull);
      await tester.enterText(
          find.byWidgetPredicate((widget) =>
              widget is TextField &&
              widget.controller?.text == '2026-11-26T11:30:00'),
          '2026-11-26T11:30:00+03:00');
      ScaffoldMessenger.of(tester.element(find.text(t.$3)))
          .hideCurrentSnackBar();
      await tester.pumpAndSettle();
      await tester.ensureVisible(find.text(t.$3));
      await tester.tap(find.text(t.$3));
      await tester.pumpAndSettle();
      expect((service.written!['appointment'] as Map)['scheduledAt'],
          '2026-11-26T11:30:00+03:00');
      expect(tester.takeException(), isNull);
      await tester.pumpWidget(const SizedBox());
      controller.dispose();
      context.dispose();
    });
    testWidgets('${entry.key}: canceled status is localized', (tester) async {
      final context = StaffContextController(FakeContext());
      context.selection = const ContextSelection(
          ContextOption('1', 'Tenant'), ContextOption('2', 'Location'));
      final service = FakeAppointments()..status = 'canceled';
      final controller = AppointmentController(
          service, FakeCustomers(), FakeVehicles(), context);
      await tester.pumpWidget(MaterialApp(
        locale: Locale(entry.key),
        supportedLocales: const [Locale('en'), Locale('tr'), Locale('es')],
        localizationsDelegates: GlobalMaterialLocalizations.delegates,
        home: AppointmentScreen(controller: controller),
      ));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Alex'));
      await tester.pumpAndSettle();
      expect(find.text(entry.value.$6), findsOneWidget);
      await tester.pumpWidget(const SizedBox());
      controller.dispose();
      context.dispose();
    });
  }
  testWidgets('validation and controller errors are localized live regions',
      (tester) async {
    final context = StaffContextController(FakeContext());
    final controller = AppointmentController(
        FakeAppointments(), FakeCustomers(), FakeVehicles(), context);
    Widget screen(String locale) => MaterialApp(
          locale: Locale(locale),
          supportedLocales: const [Locale('en'), Locale('tr'), Locale('es')],
          localizationsDelegates: GlobalMaterialLocalizations.delegates,
          home: AppointmentScreen(controller: controller),
        );
    await tester.pumpWidget(screen('en'));
    await tester.pumpAndSettle();
    expect(find.text('Select a tenant and location'), findsOneWidget);
    await tester.pumpWidget(screen('es'));
    await tester.pumpAndSettle();
    final error = find.text('Seleccione una empresa y una sede');
    expect(error, findsOneWidget);
    expect(
        find.ancestor(
            of: error,
            matching: find.byWidgetPredicate((widget) =>
                widget is Semantics && widget.properties.liveRegion == true)),
        findsWidgets);
    await tester.pumpWidget(const SizedBox());
    controller.dispose();
    context.dispose();
  });
}

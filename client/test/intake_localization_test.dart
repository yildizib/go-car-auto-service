import 'dart:async';

import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:go_electric_client/service/customer_service.dart';
import 'package:go_electric_client/service/intake_service.dart';
import 'package:go_electric_client/service/vehicle_service.dart';
import 'package:go_electric_client/service/staff_context_service.dart';
import 'package:go_electric_client/ui/intake_screen.dart';
import 'package:go_electric_client/ui_service/intake_controller.dart';
import 'package:go_electric_client/ui_service/staff_context_controller.dart';

import 'intake_test.dart' show FakeContext, FakeIntake, created;

class SearchCustomers implements CustomerService {
  @override
  Future<List<Customer>> search(String tenant, String location, String query,
          {bool suggestions = false, int offset = 0}) async =>
      [
        Customer.fromJson({
          'id': '31',
          'version': '1',
          'kind': 'person',
          'firstName': 'İpek',
          'lastName': 'García',
          'phone': '123',
          'status': 'active',
        }),
      ];
  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

class SearchVehicles implements VehicleService {
  @override
  Future<List<Vehicle>> search(String tenant, String location, String query,
          {int offset = 0}) async =>
      [
        Vehicle.fromJson({
          'id': '41',
          'version': '1',
          'plate': 'GB / 23-XY',
          'vin': 'VIN123',
          'make': 'Example',
          'model': 'EV',
          'status': 'active',
        }),
      ];
  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

class RejectingIntake extends FakeIntake {
  @override
  Future<IntakeCreated> create(
          String tenant, String location, Map<String, Object?> value) async =>
      throw const IntakeException(409);
}

void main() {
  final languages = {
    'en': (
      'Search customers',
      'Search vehicles',
      'Complaint',
      'Odometer (km)',
      'Drop-off name',
      'Drop-off phone',
      'Review intake',
      'Confirm and open visit',
      'Customer',
      'Vehicle',
      'Visit opened'
    ),
    'tr': (
      'Müşteri ara',
      'Araç ara',
      'Şikâyet',
      'Kilometre (km)',
      'Teslim edenin adı',
      'Teslim edenin telefonu',
      'Araç kabulünü gözden geçir',
      'Onayla ve servis kaydı aç',
      'Müşteri',
      'Araç',
      'Servis kaydı açıldı'
    ),
    'es': (
      'Buscar clientes',
      'Buscar vehículos',
      'Avería',
      'Kilometraje (km)',
      'Nombre de quien entrega',
      'Teléfono de quien entrega',
      'Revisar recepción',
      'Confirmar y abrir visita',
      'Cliente',
      'Vehículo',
      'Visita abierta'
    ),
  };
  for (final entry in languages.entries) {
    for (final size in [const Size(320, 568), const Size(1200, 800)]) {
      testWidgets(
          '${entry.key} ${size.width}: search, select, review and confirm',
          (tester) async {
        await tester.binding.setSurfaceSize(size);
        addTearDown(() => tester.binding.setSurfaceSize(null));
        final context = StaffContextController(FakeContext());
        context.selection = const ContextSelection(
            ContextOption('1', 'Tenant'), ContextOption('2', 'Location'));
        final service = FakeIntake();
        final controller = IntakeController(
            service, SearchCustomers(), SearchVehicles(), context);
        final t = entry.value;
        await tester.pumpWidget(MaterialApp(
          locale: Locale(entry.key),
          supportedLocales: const [Locale('en'), Locale('tr'), Locale('es')],
          localizationsDelegates: GlobalMaterialLocalizations.delegates,
          home: IntakeScreen(controller: controller),
        ));
        await tester.pumpAndSettle();
        await tester.tap(find.text(t.$1));
        await tester.pumpAndSettle();
        expect(find.text('123 · #31'), findsOneWidget);
        await tester.tap(find.text('İpek García'));
        await tester.pumpAndSettle();
        await tester.ensureVisible(find.text(t.$2));
        await tester.tap(find.text(t.$2));
        await tester.pumpAndSettle();
        expect(find.text('Example · EV · VIN123 · #41'), findsOneWidget);
        await tester.tap(find.text('GB / 23-XY'));
        await tester.pumpAndSettle();
        await tester.ensureVisible(find.widgetWithText(TextField, t.$3));
        await tester.enterText(
            find.widgetWithText(TextField, t.$3), 'Noise / ruido');
        await tester.enterText(find.widgetWithText(TextField, t.$4), '456');
        await tester.enterText(
            find.widgetWithText(TextField, t.$5), 'İpek García');
        await tester.enterText(find.widgetWithText(TextField, t.$6), '555123');
        await tester.ensureVisible(find.text(t.$7));
        await tester.tap(find.text(t.$7));
        await tester.pumpAndSettle();
        expect(find.text('${t.$9}: İpek García resolved #31'), findsOneWidget);
        expect(find.text('${t.$10}: GB / 23-XY resolved #41'), findsOneWidget);
        expect(find.textContaining('Noise / ruido'), findsOneWidget);
        await tester.ensureVisible(find.text(t.$8));
        await tester.tap(find.text(t.$8));
        await tester.pumpAndSettle();
        expect(find.text('${t.$11}: 8'), findsOneWidget);
        expect(service.body!['customerId'], '31');
        expect(service.body!['vehicleId'], '41');
        expect(service.body!['complaint'], 'Noise / ruido');
        expect(service.calls, 1);
        expect(tester.takeException(), isNull);
        await tester.pumpWidget(const SizedBox());
        controller.dispose();
        context.dispose();
      });
    }
  }
  testWidgets('preview ID fallback is localized and pending response is fenced',
      (tester) async {
    final context = StaffContextController(FakeContext());
    context.selection = const ContextSelection(
        ContextOption('1', 'Tenant'), ContextOption('2', 'Location'));
    final service = FakeIntake()..pending = Completer<IntakeCreated>();
    final controller =
        IntakeController(service, SearchCustomers(), SearchVehicles(), context);
    await tester.pumpWidget(MaterialApp(
      locale: const Locale('tr'),
      supportedLocales: const [Locale('en'), Locale('tr'), Locale('es')],
      localizationsDelegates: GlobalMaterialLocalizations.delegates,
      home: IntakeScreen(controller: controller, appointmentId: '5'),
    ));
    await tester.pumpAndSettle();
    expect(find.text('Seçilen müşteri: Kimlik: 3'), findsOneWidget);
    expect(find.text('Seçilen araç: Kimlik: 4'), findsOneWidget);
    await tester.enterText(
        find.widgetWithText(TextField, 'Kilometre (km)'), '12');
    await tester.ensureVisible(find.text('Araç kabulünü gözden geçir'));
    await tester.tap(find.text('Araç kabulünü gözden geçir'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Onayla ve servis kaydı aç'));
    await tester.pump();
    expect(service.calls, 1);
    expect(
        tester
            .widget<TextButton>(
                find.widgetWithText(TextButton, 'Onayla ve servis kaydı aç'))
            .onPressed,
        isNull);
    context.reset();
    await tester.pump();
    service.pending!.complete(created(service.body!));
    await tester.pumpAndSettle();
    expect(controller.createdId, isNull);
    expect(find.textContaining('Servis kaydı açıldı'), findsNothing);
    expect(service.calls, 1);
    await tester.pumpWidget(const SizedBox());
    controller.dispose();
    context.dispose();
  });
  testWidgets('validation and conflict are localized and announced',
      (tester) async {
    final context = StaffContextController(FakeContext());
    context.selection = const ContextSelection(
        ContextOption('1', 'Tenant'), ContextOption('2', 'Location'));
    final controller = IntakeController(
        RejectingIntake(), SearchCustomers(), SearchVehicles(), context);
    await tester.pumpWidget(MaterialApp(
      locale: const Locale('es'),
      supportedLocales: const [Locale('en'), Locale('tr'), Locale('es')],
      localizationsDelegates: GlobalMaterialLocalizations.delegates,
      home: IntakeScreen(controller: controller, appointmentId: '5'),
    ));
    await tester.pumpAndSettle();
    await tester.ensureVisible(find.text('Revisar recepción'));
    await tester.tap(find.text('Revisar recepción'));
    await tester.pump();
    expect(
        find.text(
            'Seleccione cliente y vehículo e indique la avería, los datos de entrega y el kilometraje o el motivo de su ausencia.'),
        findsOneWidget);
    ScaffoldMessenger.of(tester.element(find.text('Revisar recepción')))
        .hideCurrentSnackBar();
    await tester.pumpAndSettle();
    await tester.enterText(
        find.widgetWithText(TextField, 'Kilometraje (km)'), '42');
    await tester.ensureVisible(find.text('Revisar recepción'));
    await tester.tap(find.text('Revisar recepción'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Confirmar y abrir visita'));
    await tester.pumpAndSettle();
    final error = find.text(
        'La recepción entra en conflicto con los registros actuales. Compruébelos antes de empezar de nuevo.');
    expect(error, findsOneWidget);
    expect(
        find.ancestor(
            of: error,
            matching: find.byWidgetPredicate((widget) =>
                widget is Semantics && widget.properties.liveRegion == true)),
        findsWidgets);
    expect(controller.uncertain, isTrue);
    await tester.pumpWidget(const SizedBox());
    controller.dispose();
    context.dispose();
  });
}

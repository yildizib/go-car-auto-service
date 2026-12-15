import 'dart:async';

import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:go_electric_client/core/platform_context.dart';
import 'package:go_electric_client/facade/staff_auth_facade.dart';
import 'package:go_electric_client/facade/staff_context_facade.dart';
import 'package:go_electric_client/service/appointment_service.dart';
import 'package:go_electric_client/service/customer_service.dart';
import 'package:go_electric_client/service/platform_session_service.dart';
import 'package:go_electric_client/service/vehicle_service.dart';
import 'package:go_electric_client/service/session_service.dart';
import 'package:go_electric_client/service/staff_auth_service.dart';
import 'package:go_electric_client/service/staff_context_service.dart';
import 'package:go_electric_client/ui/app.dart';
import 'package:go_electric_client/ui/appointment_screen.dart';
import 'package:go_electric_client/ui/intake_screen.dart';
import 'package:go_electric_client/ui_service/appointment_controller.dart';
import 'package:go_electric_client/ui_service/intake_controller.dart';
import 'package:go_electric_client/ui_service/shell_controller.dart';
import 'package:go_electric_client/ui_service/staff_auth_controller.dart';
import 'package:go_electric_client/ui_service/staff_context_controller.dart';
import 'package:go_electric_client/ui_service/tenant_administration_controller.dart';

import 'intake_test.dart' show FakeIntake;
import 'shell_test.dart' show TestPlatformSession;
import 'staff_context_test.dart'
    show ContextTransport, MemoryCredentials, NoSession;

class FakeContext implements StaffContextService {
  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

class FakeCustomers implements CustomerService {
  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

class FakeVehicles implements VehicleService {
  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

class FakeAdministration extends ChangeNotifier
    implements TenantAdministrationController {
  @override
  final permissions = <String>{
    'appointment.read',
    'appointment.create',
    'appointment.update',
    'appointment.cancel',
  };
  @override
  bool allows(String permission) => permissions.contains(permission);
  @override
  bool get loading => false;
  @override
  bool get error => false;

  void grant(String permission) {
    permissions.add(permission);
    notifyListeners();
  }

  void revoke(String permission) {
    permissions.remove(permission);
    notifyListeners();
  }

  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

class FakeAppointments implements AppointmentService {
  int? failure;
  Completer<Appointment>? pending;
  Map<String, Object?>? written;
  String status = 'scheduled';
  String contactName = 'Alex';
  bool empty = false;
  int lists = 0, details = 0, writes = 0;
  Completer<void>? pendingWrite;
  String? lastFrom, lastTo, lastLocation;
  Appointment get item => Appointment.fromJson({
        'id': '1',
        'locationId': '2',
        'version': '3',
        'contactName': contactName,
        'contactPhone': '123',
        'reason': 'Service',
        'status': status,
        'scheduledAt': '2026-11-26T08:30:00.123456Z',
        'plateHint': null,
        'customerId': null,
        'vehicleId': null,
      });
  @override
  Future<List<Appointment>> list(
    String tenant,
    String location, {
    String? locationId,
    String? from,
    String? to,
    int offset = 0,
  }) async {
    lists++;
    lastFrom = from;
    lastTo = to;
    lastLocation = locationId;
    return empty ? [] : [item];
  }

  @override
  Future<Appointment> detail(String tenant, String location, String id) {
    details++;
    return pending?.future ?? Future.value(item);
  }

  @override
  Future<Map<String, Object?>> write(String method, String path, String tenant,
      String location, Map<String, Object?> body) async {
    if (failure != null) throw AppointmentException(failure!);
    writes++;
    written = body;
    if (pendingWrite != null) await pendingWrite!.future;
    if (path.endsWith('/cancel')) {
      status = 'canceled';
    } else if (body['appointment'] is Map) {
      contactName =
          (body['appointment'] as Map)['contactName'] as String? ?? contactName;
      empty = false;
    }
    return {'id': '1'};
  }

  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

Future<({StaffAuthController auth, FakeAppointments service})> staffHome(
  WidgetTester tester,
  FakeAdministration administration,
  double width,
  String language,
) async {
  tester.view.physicalSize = Size(width, 800);
  tester.view.devicePixelRatio = 1;
  tester.binding.platformDispatcher.localesTestValue = [Locale(language)];
  addTearDown(tester.view.resetPhysicalSize);
  addTearDown(tester.view.resetDevicePixelRatio);
  addTearDown(tester.binding.platformDispatcher.clearLocalesTestValue);
  final transport = ContextTransport()..single = true;
  final facade = StaffAuthFacade(transport, MemoryCredentials());
  final auth = StaffAuthController(StaffAuthService(facade));
  final context = StaffContextController(
    StaffContextService(StaffContextFacade(facade, transport)),
  );
  final shell = ShellController.service(SessionService(NoSession()));
  final appointments = FakeAppointments();
  final customers = FakeCustomers();
  final vehicles = FakeVehicles();
  final controller = AppointmentController(
    appointments,
    customers,
    vehicles,
    context,
  );
  final intake = IntakeController(FakeIntake(), customers, vehicles, context);
  addTearDown(() async {
    await tester.pumpWidget(const SizedBox());
    intake.dispose();
    controller.dispose();
    administration.dispose();
    context.dispose();
    auth.dispose();
    shell.dispose();
  });
  await shell.load();
  await tester.pumpWidget(
    FoundationApp(
      controller: shell,
      staffAuth: auth,
      staffContext: context,
      administration: administration,
      appointments: controller,
      intake: intake,
    ),
  );
  await auth.signIn('user', 'password');
  await tester.pumpAndSettle();
  return (auth: auth, service: appointments);
}

void main() {
  for (final layout in [
    (
      name: 'compact Turkish',
      width: 360.0,
      language: 'tr',
      create: 'Yeni randevu',
      appointments: 'Randevular',
      nameField: 'İlgili kişi adı',
      denied: 'Randevu erişimi kullanılamıyor',
      intake: 'Kabul akışı',
      obsolete: 'Servis iş akışları henüz kullanılamıyor.',
      obsoleteStep: 'İletişim ve zaman',
      missingPermission: 'appointment.create',
    ),
    (
      name: 'wide Spanish',
      width: 1200.0,
      language: 'es',
      create: 'Nueva cita',
      appointments: 'Citas',
      nameField: 'Nombre de contacto',
      denied: 'Acceso a citas no disponible',
      intake: 'Flujo de recepción',
      obsolete: 'Los flujos de servicio aún no están disponibles.',
      obsoleteStep: 'Contacto y hora',
      missingPermission: 'appointment.read',
    ),
  ]) {
    testWidgets(
      '${layout.name} staff shortcut opens the real form and retains list and intake',
      (tester) async {
        final administration = FakeAdministration()
          ..permissions.addAll([
            'visit.create',
            'customer.read',
            'vehicle.read',
          ]);
        final app = await staffHome(
          tester,
          administration,
          layout.width,
          layout.language,
        );
        final navigator = tester.state<NavigatorState>(find.byType(Navigator));
        final contactName = find.widgetWithText(TextField, layout.nameField);
        expect(find.text(layout.obsolete), findsNothing);
        expect(find.text(layout.appointments), findsOneWidget);
        expect(find.text(layout.intake), findsOneWidget);
        await tester.tap(find.widgetWithText(TextButton, layout.create));
        await tester.pumpAndSettle();
        expect(contactName, findsOneWidget);
        expect(find.text(layout.obsoleteStep), findsNothing);
        expect(app.service.lists, 0);

        navigator.pop();
        await tester.pumpAndSettle();
        await tester.tap(find.widgetWithText(TextButton, layout.appointments));
        await tester.pumpAndSettle();
        expect(find.text('Alex'), findsOneWidget);
        expect(contactName, findsNothing);
        expect(app.service.lists, 1);

        navigator.pop();
        await tester.pumpAndSettle();
        await tester.tap(find.widgetWithText(TextButton, layout.intake));
        await tester.pumpAndSettle();
        expect(find.byType(IntakeScreen), findsOneWidget);
      },
    );

    testWidgets(
      '${layout.name} staff missing ${layout.missingPermission} cannot open or fetch from create',
      (tester) async {
        final administration = FakeAdministration()
          ..revoke(layout.missingPermission);
        final app = await staffHome(
          tester,
          administration,
          layout.width,
          layout.language,
        );
        final navigator = tester.state<NavigatorState>(find.byType(Navigator));
        expect(find.text(layout.create), findsNothing);
        expect(
          find.text(layout.appointments),
          layout.missingPermission == 'appointment.read'
              ? findsNothing
              : findsOneWidget,
        );
        navigator.pushNamed('/appointments/new');
        await tester.pumpAndSettle();
        expect(find.text(layout.denied), findsOneWidget);
        expect(find.byType(AppointmentScreen), findsNothing);
        expect(app.service.lists, 0);
        expect(app.service.details, 0);
        expect(app.service.writes, 0);

        navigator.pop();
        await tester.pumpAndSettle();
        if (layout.missingPermission == 'appointment.read') {
          navigator.pushNamed('/appointments');
          await tester.pumpAndSettle();
          expect(find.text(layout.denied), findsOneWidget);
          expect(app.service.lists, 0);
        } else {
          await tester
              .tap(find.widgetWithText(TextButton, layout.appointments));
          await tester.pumpAndSettle();
          expect(find.text('Alex'), findsOneWidget);
          expect(find.text(layout.create), findsNothing);
          expect(app.service.lists, 1);
        }
      },
    );
  }

  testWidgets('direct create loses its form on revocation or sign-out', (
    tester,
  ) async {
    final administration = FakeAdministration();
    final app = await staffHome(tester, administration, 800, 'en');
    final navigator = tester.state<NavigatorState>(find.byType(Navigator));
    navigator.pushNamed('/appointments/new');
    await tester.pumpAndSettle();
    final contactName = find.widgetWithText(TextField, 'Contact name');
    await tester.enterText(contactName, 'Private draft');
    administration.revoke('appointment.create');
    await tester.pumpAndSettle();
    expect(find.text('Appointment access unavailable'), findsOneWidget);
    expect(contactName, findsNothing);
    expect(find.text('Private draft'), findsNothing);

    administration.grant('appointment.create');
    await tester.pumpAndSettle();
    expect(tester.widget<TextField>(contactName).controller!.text, isEmpty);
    await app.auth.signOut();
    await tester.pumpAndSettle();
    expect(contactName, findsNothing);
    expect(find.byType(AppointmentScreen), findsNothing);
    expect(app.service.lists, 0);
    expect(app.service.writes, 0);
  });

  testWidgets('platform session does not register staff appointment routes',
      (tester) async {
    final context = StaffContextController(FakeContext());
    final service = FakeAppointments();
    final appointments = AppointmentController(
        service, FakeCustomers(), FakeVehicles(), context);
    final administration = FakeAdministration();
    final shell = ShellController.platform(PlatformSessionService(
        TestPlatformSession(const PlatformContext(identity: 'Operator'))));
    addTearDown(() async {
      await tester.pumpWidget(const SizedBox());
      shell.dispose();
      appointments.dispose();
      administration.dispose();
      context.dispose();
    });
    await shell.load();
    await tester.pumpWidget(FoundationApp(
        controller: shell,
        appointments: appointments,
        administration: administration));
    final resolveRoute =
        tester.widget<MaterialApp>(find.byType(MaterialApp)).onGenerateRoute!;
    expect(find.text('Platform administration'), findsOneWidget);
    expect(find.text('New appointment'), findsNothing);
    expect(resolveRoute(const RouteSettings(name: '/appointments')), isNull);
    expect(
        resolveRoute(const RouteSettings(name: '/appointments/new')), isNull);
    expect(service.lists, 0);
  });

  StaffContextController selection() {
    final result = StaffContextController(FakeContext());
    result.selection = const ContextSelection(
        ContextOption('1', 'Tenant'), ContextOption('2', 'Location'));
    return result;
  }

  testWidgets('unchanged edit preserves exact UTC microseconds',
      (tester) async {
    final context = selection();
    final service = FakeAppointments();
    final controller = AppointmentController(
        service, FakeCustomers(), FakeVehicles(), context);
    await tester.pumpWidget(
        MaterialApp(home: AppointmentScreen(controller: controller)));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Alex'));
    await tester.pumpAndSettle();
    final local = DateTime.parse('2026-11-26T08:30:00.123456Z').toLocal();
    expect(find.text('Scheduled locally: $local'), findsOneWidget);
    await tester.tap(find.text('Edit appointment'));
    await tester.pumpAndSettle();
    await tester.ensureVisible(find.text('Save appointment'));
    await tester.tap(find.text('Save appointment'));
    await tester.pumpAndSettle();
    expect((service.written!['appointment'] as Map)['scheduledAt'],
        '2026-11-26T08:30:00.123456Z');
    expect(service.written!['version'], '3');
    await tester.pumpWidget(const SizedBox());
    controller.dispose();
    context.dispose();
  });
  testWidgets('stale response is fenced on context reset', (tester) async {
    final context = selection();
    final service = FakeAppointments()..pending = Completer<Appointment>();
    final controller = AppointmentController(
        service, FakeCustomers(), FakeVehicles(), context);
    await tester.pumpWidget(
        MaterialApp(home: AppointmentScreen(controller: controller)));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Alex'));
    await tester.pump();
    context.reset();
    service.pending!.complete(service.item);
    await tester.pumpAndSettle();
    expect(controller.selected, isNull);
    expect(find.text('Alex'), findsNothing);
    await tester.pumpWidget(const SizedBox());
    controller.dispose();
    context.dispose();
  });
  test('conflict removes stale detail and requires reload', () async {
    final context = selection();
    final service = FakeAppointments()..failure = 409;
    final controller = AppointmentController(
        service, FakeCustomers(), FakeVehicles(), context);
    await controller.open('1');
    final stale = controller.selected!;
    expect(
        await controller.save({'reason': 'Service'}, existing: stale), false);
    expect(controller.selected, isNull);
    expect(controller.reloadId, '1');
    expect(
        await controller.save({'reason': 'Service'}, existing: stale), false);
    controller.dispose();
    context.dispose();
  });
  testWidgets('converted appointment cannot be edited or canceled',
      (tester) async {
    final context = selection();
    final service = FakeAppointments()..status = 'converted';
    final controller = AppointmentController(
        service, FakeCustomers(), FakeVehicles(), context);
    await tester.pumpWidget(
        MaterialApp(home: AppointmentScreen(controller: controller)));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Alex'));
    await tester.pumpAndSettle();
    expect(
        tester
            .widget<TextButton>(
                find.widgetWithText(TextButton, 'Edit appointment'))
            .onPressed,
        isNull);
    expect(
        tester
            .widget<TextButton>(
                find.widgetWithText(TextButton, 'Cancel appointment'))
            .onPressed,
        isNull);
    await tester.pumpWidget(const SizedBox());
    controller.dispose();
    context.dispose();
  });

  testWidgets('returning refreshes filtered list after create and cancellation',
      (tester) async {
    final context = selection();
    final service = FakeAppointments()..empty = true;
    final controller = AppointmentController(
        service, FakeCustomers(), FakeVehicles(), context);
    await tester.pumpWidget(
        MaterialApp(home: AppointmentScreen(controller: controller)));
    await tester.pumpAndSettle();
    await tester.enterText(
        find.widgetWithText(
            TextField, 'From (ISO timestamp with offset, inclusive)'),
        '2026-11-01T00:00:00Z');
    await tester.tap(find.text('Apply filters'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('New appointment'));
    await tester.pumpAndSettle();
    await tester.enterText(
        find.widgetWithText(TextField, 'Contact name'), 'New');
    await tester.enterText(find.widgetWithText(TextField, 'Phone'), '123');
    await tester.enterText(find.widgetWithText(TextField, 'Reason'), 'Service');
    await tester.enterText(
        find.widgetWithText(
            TextField, 'Scheduled time (e.g. 2026-11-26T11:30:00+03:00)'),
        '2026-11-26T08:30:00.123456Z');
    await tester.ensureVisible(find.text('Save appointment'));
    await tester.tap(find.text('Save appointment'));
    await tester.pumpAndSettle();
    await tester.ensureVisible(find.text('Back to appointments'));
    await tester.tap(find.text('Back to appointments'));
    await tester.pumpAndSettle();
    expect(find.text('New'), findsOneWidget);
    expect(service.lastFrom, '2026-11-01T00:00:00Z');
    await tester.tap(find.text('New'));
    await tester.pumpAndSettle();
    await tester.ensureVisible(find.text('Cancel appointment'));
    await tester.tap(find.text('Cancel appointment'));
    await tester.pumpAndSettle();
    await tester.ensureVisible(find.text('Confirm cancellation'));
    await tester.tap(find.text('Confirm cancellation'));
    await tester.pumpAndSettle();
    await tester.ensureVisible(find.text('Back to appointments'));
    await tester.tap(find.text('Back to appointments'));
    await tester.pumpAndSettle();
    expect(find.textContaining('Cancelled · Location'), findsOneWidget);
    expect(service.lastFrom, '2026-11-01T00:00:00Z');
    await tester.pumpWidget(const SizedBox());
    controller.dispose();
    context.dispose();
  });

  testWidgets('pending save blocks navigation and competing writes',
      (tester) async {
    final context = selection();
    final service = FakeAppointments()..pendingWrite = Completer<void>();
    final controller = AppointmentController(
        service, FakeCustomers(), FakeVehicles(), context);
    await tester.pumpWidget(
        MaterialApp(home: AppointmentScreen(controller: controller)));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Alex'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Edit appointment'));
    await tester.pumpAndSettle();
    await tester.ensureVisible(find.text('Save appointment'));
    await tester.tap(find.text('Save appointment'));
    await tester.pump();
    expect(controller.mutating, isTrue);
    expect(
        tester
            .widget<TextButton>(
                find.widgetWithText(TextButton, 'Cancel editing'))
            .onPressed,
        isNull);
    expect(await controller.cancel(), isFalse);
    expect(await controller.save({'contactName': 'Duplicate'}), isFalse);
    expect(service.writes, 1);
    service.pendingWrite!.complete();
    await tester.pumpAndSettle();
    expect(find.text('Status: Scheduled'), findsOneWidget);
    await tester.pumpWidget(const SizedBox());
    controller.dispose();
    context.dispose();
  });

  testWidgets('revoked cancel permission hides pending confirmation',
      (tester) async {
    final context = selection();
    final service = FakeAppointments();
    final administration = FakeAdministration();
    final controller = AppointmentController(
        service, FakeCustomers(), FakeVehicles(), context);
    await tester.pumpWidget(MaterialApp(
        home: AppointmentScreen(
            controller: controller, administration: administration)));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Alex'));
    await tester.pumpAndSettle();
    await tester.ensureVisible(find.text('Cancel appointment'));
    await tester.tap(find.text('Cancel appointment'));
    await tester.pumpAndSettle();
    expect(find.text('Confirm cancellation'), findsOneWidget);
    administration.revoke('appointment.cancel');
    await tester.pumpAndSettle();
    expect(find.text('Confirm cancellation'), findsNothing);
    expect(service.writes, 0);
    await tester.pumpWidget(const SizedBox());
    controller.dispose();
    administration.dispose();
    context.dispose();
  });

  test('context reset fences an in-flight mutation response', () async {
    final context = selection();
    final service = FakeAppointments()..pendingWrite = Completer<void>();
    final controller = AppointmentController(
        service, FakeCustomers(), FakeVehicles(), context);
    final pending = controller.save({'contactName': 'New'});
    expect(controller.mutating, isTrue);
    context.reset();
    service.pendingWrite!.complete();
    expect(await pending, isFalse);
    expect(controller.selected, isNull);
    expect(controller.items, isEmpty);
    expect(controller.mutating, isFalse);
    controller.dispose();
    context.dispose();
  });
}

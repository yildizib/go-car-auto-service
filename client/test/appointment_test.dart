import 'dart:async';
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:go_electric_client/service/appointment_service.dart';
import 'package:go_electric_client/service/customer_service.dart';
import 'package:go_electric_client/service/vehicle_service.dart';
import 'package:go_electric_client/service/staff_context_service.dart';
import 'package:go_electric_client/ui/appointment_screen.dart';
import 'package:go_electric_client/ui_service/appointment_controller.dart';
import 'package:go_electric_client/ui_service/staff_context_controller.dart';
import 'package:go_electric_client/ui_service/tenant_administration_controller.dart';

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
  int writes = 0;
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
  Future<List<Appointment>> list(String tenant, String location,
      {String? locationId, String? from, String? to, int offset = 0}) async {
    lastFrom = from;
    lastTo = to;
    lastLocation = locationId;
    return empty ? [] : [item];
  }

  @override
  Future<Appointment> detail(String tenant, String location, String id) =>
      pending?.future ?? Future.value(item);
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

void main() {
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

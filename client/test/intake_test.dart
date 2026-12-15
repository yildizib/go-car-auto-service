import 'dart:async';
import 'package:go_electric_client/core/context.dart';
import 'package:go_electric_client/service/session_service.dart';
import 'package:go_electric_client/ui/app.dart';
import 'package:go_electric_client/ui_service/shell_controller.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:go_electric_client/service/intake_service.dart';
import 'package:go_electric_client/service/customer_service.dart';
import 'package:go_electric_client/service/vehicle_service.dart';
import 'package:go_electric_client/service/staff_context_service.dart';
import 'package:go_electric_client/ui/intake_screen.dart';
import 'package:go_electric_client/ui_service/intake_controller.dart';
import 'package:go_electric_client/ui_service/staff_context_controller.dart';
import 'shell_test.dart' show MutableSession;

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

class FakeIntake implements IntakeService {
  String location = '2';
  String appointmentId = '5';
  bool convertible = true;
  Map<String, Object?>? body;
  Completer<IntakeCreated>? pending;
  int calls = 0;
  IntakePreview get data => IntakePreview.fromJson({
        'appointmentId': appointmentId,
        'version': '7',
        'locationId': location,
        'customerId': '3',
        'vehicleId': '4',
        'contactName': 'Alex',
        'contactPhone': '123',
        'complaint': 'Service',
        'plateHint': 'ABC',
        'canConvert': convertible,
      });
  @override
  Future<IntakePreview> preview(
          String tenant, String location, String id) async =>
      data;
  @override
  Future<IntakeResolution> resolve(String tenant, String location,
          String customerId, String vehicleId) async =>
      IntakeResolution.fromJson({
        'customerId': customerId,
        'vehicleId': vehicleId,
        'locationId': location,
        'customerName': customerId == '31' ? 'İpek García resolved' : 'Alex',
        'plate': vehicleId == '41' ? 'GB / 23-XY resolved' : 'ABC',
      });
  @override
  Future<IntakeCreated> create(
      String tenant, String location, Map<String, Object?> value) async {
    calls++;
    body = value;
    return pending == null
        ? created(value, changes: {'locationId': location})
        : pending!.future;
  }

  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

IntakeCreated created(Map<String, Object?> body,
        {Map<String, Object?> changes = const {}}) =>
    IntakeCreated.fromJson({
      'id': '8',
      'version': '1',
      'locationId': '2',
      'customerId': body['customerId'],
      'vehicleId': body['vehicleId'],
      'appointmentId': body['appointmentId'],
      'status': 'open',
      'createdAt': '2026-11-26T08:30:00Z',
      ...changes,
    });

class PendingResolution extends FakeIntake {
  final pendingResolution = Completer<IntakeResolution>();
  @override
  Future<IntakeResolution> resolve(String tenant, String location,
          String customerId, String vehicleId) =>
      pendingResolution.future;
}

class ConflictingResolution extends FakeIntake {
  @override
  Future<IntakeResolution> resolve(String tenant, String location,
          String customerId, String vehicleId) async =>
      throw const IntakeException(409);
}

IntakeResolution resolved(
        {String customer = '3', String vehicle = '4', String location = '2'}) =>
    IntakeResolution.fromJson({
      'customerId': customer,
      'vehicleId': vehicle,
      'locationId': location,
      'customerName': 'Server customer',
      'plate': 'Server plate',
    });

void main() {
  StaffContextController selection() {
    final c = StaffContextController(FakeContext());
    c.selection = const ContextSelection(
        ContextOption('1', 'Tenant'), ContextOption('2', 'Location'));
    return c;
  }

  testWidgets('app route uses appointment argument and guards real intake',
      (tester) async {
    final context = selection(), service = FakeIntake();
    final intake =
        IntakeController(service, FakeCustomers(), FakeVehicles(), context);
    final session = MutableSession()
      ..context = const ActiveContext(tenant: 'Tenant', location: 'Location');
    final shell = ShellController.service(SessionService(session));
    await shell.load();
    await tester.pumpWidget(FoundationApp(controller: shell, intake: intake));
    tester
        .state<NavigatorState>(find.byType(Navigator))
        .pushNamed('/intake', arguments: '5');
    await tester.pumpAndSettle();
    expect(find.byType(IntakeScreen), findsOneWidget);
    expect(intake.preview?.appointmentId, '5');
    expect(find.text('Service'), findsOneWidget);
    session.context = null;
    await shell.load();
    await tester.pumpAndSettle();
    expect(find.byType(IntakeScreen), findsNothing);
    expect(find.text('Service'), findsNothing);
    expect(intake.preview, isNull);
    await tester.pumpWidget(const SizedBox());
    intake.dispose();
    context.dispose();
    shell.dispose();
  });

  testWidgets(
      'arrival prefill, review and confirmation carry appointment version',
      (tester) async {
    final context = selection(), service = FakeIntake();
    final controller =
        IntakeController(service, FakeCustomers(), FakeVehicles(), context);
    await tester.pumpWidget(MaterialApp(
        home: IntakeScreen(controller: controller, appointmentId: '5')));
    await tester.pumpAndSettle();
    expect(find.text('Service'), findsOneWidget);
    expect(find.text('Alex'), findsOneWidget);
    await tester.enterText(
        find.widgetWithText(TextField, 'Odometer (km)'), '123');
    await tester.ensureVisible(find.text('Review intake'));
    await tester.tap(find.text('Review intake'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Confirm and open visit'));
    await tester.pumpAndSettle();
    expect(service.body, containsPair('appointmentId', '5'));
    expect(service.body, containsPair('appointmentVersion', '7'));
    expect(service.body, containsPair('odometerKm', 123));
    expect(service.body!['dropOff'], {'name': 'Alex', 'phone': '123'});
    expect(find.text('Visit opened: 8'), findsOneWidget);
    await tester.pumpWidget(const SizedBox());
    controller.dispose();
    context.dispose();
  });
  testWidgets(
      'wrong location requires explicit direct intake without appointment linkage',
      (tester) async {
    final context = selection(), service = FakeIntake()..location = '9';
    final controller =
        IntakeController(service, FakeCustomers(), FakeVehicles(), context);
    await tester.pumpWidget(MaterialApp(
        home: IntakeScreen(controller: controller, appointmentId: '5')));
    await tester.pumpAndSettle();
    expect(find.textContaining('another location'), findsOneWidget);
    await tester.tap(find.text('Continue as direct intake'));
    await tester.pumpAndSettle();
    await tester.enterText(
        find.widgetWithText(TextField, 'Odometer unavailable reason'),
        'Unavailable');
    await tester.ensureVisible(find.text('Review intake'));
    await tester.tap(find.text('Review intake'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Confirm and open visit'));
    await tester.pumpAndSettle();
    expect(service.body, isNot(contains('appointmentId')));
    expect(service.body, isNot(contains('appointmentVersion')));
    expect(service.body!['odometerUnavailableReason'], 'Unavailable');
    await tester.pumpWidget(const SizedBox());
    controller.dispose();
    context.dispose();
  });
  test(
      'pending and uncertain mutation cannot be replayed; context fences response',
      () async {
    final context = selection(),
        service = FakeIntake()..pending = Completer<IntakeCreated>();
    final controller =
        IntakeController(service, FakeCustomers(), FakeVehicles(), context);
    await controller.loadPreview('5');
    await controller.resolveForReview();
    final pending = controller.create({'complaint': 'Service'});
    expect(await controller.create({'complaint': 'Service'}), false);
    context.reset();
    service.pending!.complete(created(service.body!));
    expect(await pending, false);
    expect(controller.createdId, isNull);
    expect(controller.preview, isNull);
    expect(service.calls, 1);
    controller.dispose();
    context.dispose();
  });
  testWidgets('a mismatched appointment preview can be reloaded safely',
      (tester) async {
    final context = selection(), service = FakeIntake()..appointmentId = '6';
    final controller =
        IntakeController(service, FakeCustomers(), FakeVehicles(), context);
    await tester.pumpWidget(MaterialApp(
        home: IntakeScreen(controller: controller, appointmentId: '5')));
    await tester.pumpAndSettle();
    expect(controller.preview, isNull);
    expect(find.text('Appointment preview unavailable.'), findsOneWidget);
    service.appointmentId = '5';
    await tester.tap(find.text('Reload appointment'));
    await tester.pumpAndSettle();
    expect(controller.preview?.appointmentId, '5');
    expect(find.text('Service'), findsOneWidget);
    expect(service.calls, 0);
    await tester.pumpWidget(const SizedBox());
    controller.dispose();
    context.dispose();
  });
  test('unknown result and conflict prohibit automatic retry', () async {
    for (final failure in [Exception('network'), const IntakeException(409)]) {
      final context = selection(),
          service = FakeIntake()..pending = Completer<IntakeCreated>();
      final controller =
          IntakeController(service, FakeCustomers(), FakeVehicles(), context);
      await controller.loadPreview('5');
      await controller.resolveForReview();
      final result = controller.create({'complaint': 'Service'});
      service.pending!.completeError(failure);
      expect(await result, false);
      expect(controller.uncertain, isTrue);
      expect(await controller.create({'complaint': 'Service'}), false);
      expect(service.calls, 1);
      controller.dispose();
      context.dispose();
    }
  });
  test(
      'preview mismatches and context or selection changes cannot authorize creation',
      () async {
    for (final mismatch in [
      resolved(customer: '99'),
      resolved(vehicle: '99'),
      resolved(location: '99'),
    ]) {
      final context = selection(), service = PendingResolution();
      final controller =
          IntakeController(service, FakeCustomers(), FakeVehicles(), context);
      await controller.loadPreview('5');
      final pending = controller.resolveForReview();
      service.pendingResolution.complete(mismatch);
      expect(await pending, isFalse);
      expect(controller.resolution, isNull);
      expect(await controller.create({}), isFalse);
      expect(service.calls, 0);
      controller.dispose();
      context.dispose();
    }
    for (final changeContext in [true, false]) {
      final context = selection(), service = PendingResolution();
      final controller =
          IntakeController(service, FakeCustomers(), FakeVehicles(), context);
      await controller.loadPreview('5');
      final pending = controller.resolveForReview();
      if (changeContext) {
        context.reset();
      } else {
        controller.chooseVehicle('9');
      }
      service.pendingResolution.complete(resolved());
      expect(await pending, isFalse);
      expect(controller.resolution, isNull);
      expect(await controller.create({}), isFalse);
      expect(service.calls, 0);
      controller.dispose();
      context.dispose();
    }
  });
  test('preview conflict remains retryable and cannot create a visit',
      () async {
    final context = selection(), service = ConflictingResolution();
    final controller =
        IntakeController(service, FakeCustomers(), FakeVehicles(), context);
    await controller.loadPreview('5');
    expect(await controller.resolveForReview(), isFalse);
    expect(controller.error, IntakeError.conflict);
    expect(controller.uncertain, isFalse);
    expect(await controller.create({}), isFalse);
    expect(service.calls, 0);
    controller.dispose();
    context.dispose();
  });
  test('mismatched or malformed success blocks replay as unknown', () async {
    for (final changes in [
      {'locationId': '9'},
      {'customerId': '9'},
      {'vehicleId': '9'},
      {'appointmentId': null},
    ]) {
      final context = selection();
      final service = FakeIntake()..pending = Completer<IntakeCreated>();
      final controller =
          IntakeController(service, FakeCustomers(), FakeVehicles(), context);
      await controller.loadPreview('5');
      await controller.resolveForReview();
      final pending = controller.create({});
      service.pending!.complete(created(service.body!, changes: changes));
      expect(await pending, isFalse);
      expect(controller.createdId, isNull);
      expect(controller.uncertain, isTrue);
      expect(controller.error, IntakeError.unknownOutcome);
      expect(await controller.create({}), isFalse);
      expect(service.calls, 1);
      controller.dispose();
      context.dispose();
    }
    final context = selection();
    final service = FakeIntake()..pending = Completer<IntakeCreated>();
    final controller =
        IntakeController(service, FakeCustomers(), FakeVehicles(), context);
    await controller.loadPreview('5');
    await controller.resolveForReview();
    final pending = controller.create({});
    service.pending!.completeError(const FormatException('Malformed success'));
    expect(await pending, isFalse);
    expect(controller.uncertain, isTrue);
    expect(controller.createdId, isNull);
    expect(await controller.create({}), isFalse);
    expect(service.calls, 1);
    controller.dispose();
    context.dispose();
  });
  test('explicit 400 and 404 remain correctable', () async {
    for (final status in [400, 404]) {
      final context = selection();
      final service = FakeIntake()..pending = Completer<IntakeCreated>();
      final controller =
          IntakeController(service, FakeCustomers(), FakeVehicles(), context);
      await controller.loadPreview('5');
      await controller.resolveForReview();
      final pending = controller.create({});
      service.pending!.completeError(IntakeException(status));
      expect(await pending, isFalse);
      expect(controller.uncertain, isFalse);
      expect(controller.error,
          status == 400 ? IntakeError.invalid : IntakeError.notFound);
      expect(controller.resolution == null, status == 404);
      expect(service.calls, 1);
      controller.dispose();
      context.dispose();
    }
  });
  test('created response requires complete IDs, open status and UTC', () {
    final base = <String, Object?>{
      'id': '8',
      'version': '1',
      'locationId': '2',
      'customerId': '3',
      'vehicleId': '4',
      'appointmentId': null,
      'status': 'open',
      'createdAt': '2026-11-26T08:30:00Z',
    };
    expect(IntakeCreated.fromJson(base).createdAt.isUtc, isTrue);
    for (final update in [
      {'id': '0'},
      {'version': '01'},
      {'locationId': 'bad'},
      {'customerId': '9223372036854775808'},
      {'vehicleId': null},
      {'appointmentId': '0'},
      {'status': 'closed'},
      {'createdAt': '2026-11-26T08:30:00+00:00'},
      {'createdAt': '2026-02-30T08:30:00Z'},
    ]) {
      expect(() => IntakeCreated.fromJson({...base, ...update}),
          throwsA(isA<Object>()));
    }
    final missing = {...base}..remove('appointmentId');
    expect(() => IntakeCreated.fromJson(missing), throwsFormatException);
  });
}

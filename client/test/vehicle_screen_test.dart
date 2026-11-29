import 'dart:async';

import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:go_electric_client/service/customer_service.dart';
import 'package:go_electric_client/service/staff_context_service.dart';
import 'package:go_electric_client/service/vehicle_service.dart';
import 'package:go_electric_client/ui/vehicle_screen.dart';
import 'package:go_electric_client/ui_service/staff_context_controller.dart';
import 'package:go_electric_client/ui_service/vehicle_controller.dart';

class FakeContext implements StaffContextService {
  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

class FakeCustomers implements CustomerService {
  int? failure;
  @override
  Future<List<Customer>> search(String tenant, String location, String query,
      {bool suggestions = false, int offset = 0}) async {
    if (failure != null) throw CustomerException(failure!);
    return [
      Customer.fromJson({
        'id': '5',
        'version': '1',
        'kind': 'person',
        'firstName': 'Alex',
        'lastName': 'Smith',
        'status': 'active',
      })
    ];
  }

  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

class FakeVehicles implements VehicleService {
  bool delivered = false;
  int? failure;
  int? searchFailure;
  final queries = <String>[];
  Completer<Vehicle>? pending;
  Map<String, Object?>? written;
  Vehicle get vehicle => Vehicle.fromJson({
        'id': '1',
        'version': '1',
        'plate': 'GB / A-12',
        'status': 'active',
        'delivered': delivered,
        'associations': [
          {
            'id': '3',
            'customerId': '4',
            'validFrom': '2026-01-01T00:00:00Z',
            'validTo': null
          }
        ],
      });
  @override
  Future<List<Vehicle>> search(String tenant, String location, String query,
      {int offset = 0}) async {
    queries.add(query);
    if (searchFailure != null) throw VehicleException(searchFailure!);
    return [vehicle];
  }

  @override
  Future<Vehicle> detail(String tenant, String location, String id) =>
      pending?.future ?? Future.value(vehicle);
  @override
  Future<Map<String, Object?>> write(String method, String path, String tenant,
      String location, Map<String, Object?> body) async {
    if (failure != null) throw VehicleException(failure!);
    written = body;
    return {'id': '1'};
  }

  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

void main() {
  StaffContextController selection() {
    final context = StaffContextController(FakeContext());
    context.selection = const ContextSelection(
        ContextOption('1', 'Tenant A'), ContextOption('2', 'Location A'));
    return context;
  }

  testWidgets('delivered detail displays history and disables changes',
      (tester) async {
    final context = selection();
    final service = FakeVehicles()..delivered = true;
    final controller = VehicleController(service, FakeCustomers(), context);
    await tester
        .pumpWidget(MaterialApp(home: VehicleScreen(controller: controller)));
    await tester.pumpAndSettle();
    await tester.tap(find.text('GB / A-12'));
    await tester.pumpAndSettle();
    expect(
        find.text('Delivered: changes require an amendment.'), findsOneWidget);
    expect(find.text('Customer 4 (current)'), findsOneWidget);
    expect(
        tester
            .widget<TextButton>(find.widgetWithText(TextButton, 'Edit vehicle'))
            .onPressed,
        isNull);
    expect(
        tester
            .widget<TextButton>(
                find.widgetWithText(TextButton, 'Change customer'))
            .onPressed,
        isNull);
    await tester.pumpWidget(const SizedBox());
    controller.dispose();
    context.dispose();
  });

  testWidgets('context reset fences late detail and clears private form data',
      (tester) async {
    final context = selection();
    final service = FakeVehicles()..pending = Completer<Vehicle>();
    final controller = VehicleController(service, FakeCustomers(), context);
    await tester
        .pumpWidget(MaterialApp(home: VehicleScreen(controller: controller)));
    await tester.pumpAndSettle();
    await tester.tap(find.text('GB / A-12'));
    await tester.pump();
    context.reset();
    service.pending!.complete(service.vehicle);
    await tester.pumpAndSettle();
    expect(controller.selected, isNull);
    expect(find.text('GB / A-12'), findsNothing);
    expect(find.text('Tenant: —'), findsOneWidget);
    await tester.pumpWidget(const SizedBox());
    controller.dispose();
    context.dispose();
  });

  testWidgets('leaving the route fences a pending detail response',
      (tester) async {
    final context = selection();
    final service = FakeVehicles()..pending = Completer<Vehicle>();
    final controller = VehicleController(service, FakeCustomers(), context);
    await tester
        .pumpWidget(MaterialApp(home: VehicleScreen(controller: controller)));
    await tester.pumpAndSettle();
    await tester.tap(find.text('GB / A-12'));
    await tester.pump();
    await tester.pumpWidget(const SizedBox());
    service.pending!.complete(service.vehicle);
    await tester.pump();
    expect(controller.selected, isNull);
    controller.dispose();
    context.dispose();
  });

  testWidgets('customer change requires explicit confirmation', (tester) async {
    final context = selection();
    final service = FakeVehicles();
    final controller = VehicleController(service, FakeCustomers(), context);
    await tester
        .pumpWidget(MaterialApp(home: VehicleScreen(controller: controller)));
    await tester.pumpAndSettle();
    await tester.tap(find.text('GB / A-12'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Change customer'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Find customers'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Alex Smith').first);
    await tester.pumpAndSettle();
    expect(service.written, isNull);
    await tester.ensureVisible(find.text('Confirm customer change'));
    await tester.tap(find.text('Confirm customer change'));
    await tester.pumpAndSettle();
    expect(service.written, {'version': '1', 'customerId': '5'});
    await tester.pumpWidget(const SizedBox());
    controller.dispose();
    context.dispose();
  });

  testWidgets('create selects a customer and sends foreign plate without VIN',
      (tester) async {
    final context = selection();
    final service = FakeVehicles();
    final controller = VehicleController(service, FakeCustomers(), context);
    await tester
        .pumpWidget(MaterialApp(home: VehicleScreen(controller: controller)));
    await tester.pumpAndSettle();
    await tester.tap(find.text('New vehicle'));
    await tester.pumpAndSettle();
    await tester.enterText(
        find.widgetWithText(TextField, 'Plate (free text)'), 'GB / 23-XY');
    expect(
        find.text(
            'Warning: without a VIN, identifying duplicate vehicles is less reliable.'),
        findsOneWidget);
    await tester.ensureVisible(find.text('Find customers'));
    await tester.tap(find.text('Find customers'));
    await tester.pumpAndSettle();
    await tester.ensureVisible(find.text('Alex Smith'));
    await tester.tap(find.text('Alex Smith'));
    await tester.pumpAndSettle();
    await tester.ensureVisible(find.text('Save vehicle'));
    await tester.tap(find.text('Save vehicle'));
    await tester.pumpAndSettle();
    expect(service.written, containsPair('customerId', '5'));
    expect(service.written!['vehicle'], containsPair('plate', 'GB / 23-XY'));
    expect(service.written!['vehicle'], containsPair('vin', ''));
    await tester.pumpWidget(const SizedBox());
    controller.dispose();
    context.dispose();
  });

  test('write conflicts and permission failures are visible', () async {
    final context = selection();
    final service = FakeVehicles();
    final controller = VehicleController(service, FakeCustomers(), context);
    service.failure = 409;
    expect(await controller.save({'plate': 'X'}, '5'), false);
    expect(controller.error, VehicleError.conflict);
    service.failure = 403;
    expect(await controller.save({'plate': 'X'}, '5'), false);
    expect(controller.error, VehicleError.forbidden);
    controller.dispose();
    context.dispose();
  });

  testWidgets('denial clears stale rows, selected data and customer choices',
      (tester) async {
    final context = selection();
    final service = FakeVehicles();
    final customers = FakeCustomers();
    final controller = VehicleController(service, customers, context);
    await tester
        .pumpWidget(MaterialApp(home: VehicleScreen(controller: controller)));
    await tester.pumpAndSettle();
    await tester.tap(find.text('GB / A-12'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Change customer'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Find customers'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Alex Smith').first);
    await tester.pumpAndSettle();
    customers.failure = 403;
    await tester.tap(find.text('Find customers'));
    await tester.pumpAndSettle();
    expect(find.text('Alex Smith'), findsNothing);
    expect(find.text('GB / A-12'), findsNothing);
    expect(find.text('Customer access forbidden'), findsOneWidget);
    expect(controller.selected, isNull);
    expect(controller.items, isEmpty);
    expect(controller.customers, isEmpty);
    await tester.pumpWidget(const SizedBox());
    controller.dispose();
    context.dispose();
  });

  testWidgets('conflicted edit cannot be retried until details reload',
      (tester) async {
    final context = selection();
    final service = FakeVehicles();
    final controller = VehicleController(service, FakeCustomers(), context);
    await tester
        .pumpWidget(MaterialApp(home: VehicleScreen(controller: controller)));
    await tester.pumpAndSettle();
    await tester.tap(find.text('GB / A-12'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Edit vehicle'));
    await tester.pumpAndSettle();
    service.failure = 409;
    await tester.ensureVisible(find.text('Save vehicle'));
    await tester.tap(find.text('Save vehicle'));
    await tester.pumpAndSettle();
    expect(find.text('Reload vehicle details before making changes.'),
        findsOneWidget);
    expect(find.text('Save vehicle'), findsNothing);
    expect(controller.selected, isNull);
    service.delivered = true;
    await tester.tap(find.text('Reload vehicle'));
    await tester.pumpAndSettle();
    expect(
        find.text('Delivered: changes require an amendment.'), findsOneWidget);
    expect(
        tester
            .widget<TextButton>(find.widgetWithText(TextButton, 'Edit vehicle'))
            .onPressed,
        isNull);
    await tester.pumpWidget(const SizedBox());
    controller.dispose();
    context.dispose();
  });

  test('matches query both identifiers and deduplicate; denial clears caches',
      () async {
    final context = selection();
    final service = FakeVehicles();
    final customers = FakeCustomers();
    final controller = VehicleController(service, customers, context);
    await controller.search('');
    await controller.open('1');
    await controller.findCustomers('');
    await controller.findMatches('PLATE', 'VIN');
    expect(service.queries, containsAll(['PLATE', 'VIN']));
    expect(controller.matches.length, 1);
    service.searchFailure = 401;
    await controller.search('');
    expect(controller.error, VehicleError.sessionExpired);
    expect(controller.items, isEmpty);
    expect(controller.matches, isEmpty);
    expect(controller.customers, isEmpty);
    expect(controller.selected, isNull);
    controller.dispose();
    context.dispose();
  });

  testWidgets('next is disabled at the maximum offset', (tester) async {
    final context = selection();
    final service = FakeVehicles();
    final controller = VehicleController(service, FakeCustomers(), context);
    await tester
        .pumpWidget(MaterialApp(home: VehicleScreen(controller: controller)));
    await tester.pumpAndSettle();
    controller.items = List.filled(25, service.vehicle);
    controller.offset = 1000000;
    await tester
        .pumpWidget(MaterialApp(home: VehicleScreen(controller: controller)));
    await tester.ensureVisible(find.text('Next'));
    expect(
        tester
            .widget<TextButton>(find.widgetWithText(TextButton, 'Next'))
            .onPressed,
        isNull);
    await tester.pumpWidget(const SizedBox());
    controller.dispose();
    context.dispose();
  });

  testWidgets('context actions invoke supplied callbacks', (tester) async {
    final context = selection();
    final controller =
        VehicleController(FakeVehicles(), FakeCustomers(), context);
    var changes = 0, signouts = 0;
    await tester.pumpWidget(MaterialApp(
        home: VehicleScreen(
      controller: controller,
      onChangeLocation: () => changes++,
      onSignOut: () => signouts++,
    )));
    await tester.pumpAndSettle();
    await tester.tap(find.byTooltip('Change tenant or location'));
    await tester.tap(find.byTooltip('Sign out'));
    expect(changes, 1);
    expect(signouts, 1);
    await tester.pumpWidget(const SizedBox());
    controller.dispose();
    context.dispose();
  });
}

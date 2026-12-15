import 'dart:async';
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:go_electric_client/service/staff_context_service.dart';
import 'package:go_electric_client/service/visit_service.dart';
import 'package:go_electric_client/ui/visit_screen.dart';
import 'package:go_electric_client/ui_service/staff_context_controller.dart';
import 'package:go_electric_client/ui_service/visit_controller.dart';
import 'package:go_electric_client/ui_service/tenant_administration_controller.dart';
import 'intake_test.dart' show FakeContext;
import 'shell_test.dart' show MutableSession;
import 'package:go_electric_client/core/context.dart';
import 'package:go_electric_client/service/session_service.dart';
import 'package:go_electric_client/ui/app.dart';
import 'package:go_electric_client/ui_service/shell_controller.dart';

Visit visit(
        {String version = '1',
        String location = '2',
        String status = 'open',
        String customer = '3',
        String complaint = 'Noise',
        int odometer = 10,
        Map<String, Object?> lifecycle = const {}}) =>
    Visit.fromJson({
      'id': '8',
      'version': version,
      'locationId': location,
      'customerId': customer,
      'vehicleId': '4',
      'customerName': 'Alex',
      'plate': 'ABC',
      'status': status,
      'createdAt': '2026-11-26T08:30:00.123456Z',
      'closedAt': null,
      'appointmentId': null,
      'previousVisitId': null,
      'odometerKm': odometer,
      'odometerUnavailableReason': null,
      'complaint': complaint,
      'resultSummary': null,
      'pendingItemsReason': null,
      'cancellationReason': null,
      'transferReason': null,
      'updatedAt': null,
      'handovers': [],
      ...lifecycle,
    });

class FakeVisits implements VisitService {
  Visit data = visit();
  final details = <String, Visit>{};
  int calls = 0;
  Map<String, Object?>? body;
  Object? failure;
  Completer<Visit>? pending;
  bool listFails = false;
  String? requestedLocation;
  Visit? updateResult;
  VisitLifecycle? action;
  @override
  Future<List<Visit>> list(String tenant, String location,
      {String? locationId,
      String? status,
      String? from,
      String? to,
      int offset = 0}) async {
    requestedLocation = locationId;
    if (listFails) throw const VisitException(400);
    return [data];
  }

  @override
  Future<Visit> detail(String tenant, String location, String id) async =>
      details[id] ?? data;
  @override
  Future<Visit> update(String tenant, String location, String id,
      Map<String, Object?> value) async {
    calls++;
    body = value;
    if (failure != null) throw failure!;
    return pending?.future ??
        updateResult ??
        visit(
            version: '2',
            complaint: value['complaint'] as String,
            odometer: value['odometerKm'] as int);
  }

  @override
  Future<Visit> finalize(String tenant, String location, String id,
      VisitLifecycle action, Map<String, Object?> value) async {
    calls++;
    this.action = action;
    body = value;
    if (failure != null) throw failure!;
    return updateResult!;
  }

  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

class FakeAccess extends ChangeNotifier
    implements TenantAdministrationController {
  @override
  final permissions = <String>{'visit.read', 'visit.update_open'};
  @override
  bool allows(String permission) => permissions.contains(permission);
  void revoke(String permission) {
    permissions.remove(permission);
    notifyListeners();
  }

  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

StaffContextController selection() {
  final c = StaffContextController(FakeContext());
  c.selection = const ContextSelection(
      ContextOption('1', 'Tenant'), ContextOption('2', 'Location'));
  c.locations = [const ContextOption('2', 'Location')];
  return c;
}

void main() {
  testWidgets(
      'linked visit opens its read-only predecessor at another location',
      (tester) async {
    final context = selection();
    final service = FakeVisits()
      ..data = visit(lifecycle: {'previousVisitId': '7'})
      ..details['7'] = visit(location: '9', status: 'closed', lifecycle: {
        'id': '7',
        'nextVisitIds': ['8'],
        'closedAt': '2026-11-26T08:00:00.000000Z',
        'resultSummary': 'Transferred',
      });
    final controller = VisitController(service, context);
    await tester.pumpWidget(
        MaterialApp(home: VisitScreen(controller: controller, initialId: '8')));
    await tester.pumpAndSettle();
    final predecessor = find.widgetWithText(TextButton, 'Previous visit: #7');
    await tester.ensureVisible(predecessor);
    await tester.tap(predecessor);
    await tester.pumpAndSettle();

    expect(controller.selected?.id, '7');
    expect(find.text('Visit location: #9'), findsOneWidget);
    expect(find.text('Status: Closed'), findsOneWidget);
    expect(find.text('Edit open visit'), findsNothing);
    expect(find.text('Result summary: Transferred'), findsOneWidget);
    final next = find.text('Next linked visit: #8');
    await tester.ensureVisible(next);
    await tester.tap(next);
    await tester.pumpAndSettle();
    expect(controller.selected?.id, '8');
    await tester.pumpWidget(const SizedBox.shrink());
    controller.dispose();
    context.dispose();
  });
  testWidgets('pickup review submits trimmed fields and locks the closed visit',
      (tester) async {
    final context = selection();
    final service = FakeVisits()
      ..updateResult = visit(version: '2', status: 'closed', lifecycle: {
        'closedAt': '2026-11-27T08:30:00.000000Z',
        'resultSummary': 'Done',
        'pendingItemsReason': 'Part on order',
        'handovers': [
          {
            'kind': 'pickup',
            'personName': 'Collector',
            'personPhone': null,
            'createdAt': '2026-11-27T08:30:00.000000Z',
          },
        ],
      });
    final controller = VisitController(service, context);
    final access = FakeAccess()..permissions.add('visit.close');
    await tester.pumpWidget(MaterialApp(
        home: VisitScreen(
            controller: controller, administration: access, initialId: '8')));
    await tester.pumpAndSettle();
    Future<void> tap(String label) async {
      final finder = find.text(label);
      await tester.ensureVisible(finder);
      await tester.tap(finder);
      await tester.pumpAndSettle();
    }

    expect(find.text('Cancel visit'), findsNothing);
    await tap('Close with pickup');
    await tester.enterText(
        find.widgetWithText(TextField, 'Result summary'), ' Done ');
    await tester.enterText(
        find.widgetWithText(TextField, 'Pickup person’s name'), ' Collector ');
    await tester.enterText(
        find.widgetWithText(TextField, 'Pending items reason'),
        ' Part on order ');
    await tap('Review');
    expect(service.calls, 0);
    expect(find.text('Pickup person’s name: Collector'), findsOneWidget);
    await tap('Confirm pickup and close');
    expect(service.action, VisitLifecycle.close);
    expect(service.body, {
      'version': '1',
      'resultSummary': 'Done',
      'pickupName': 'Collector',
      'pendingItemsReason': 'Part on order',
    });
    expect(find.text('Status: Closed'), findsOneWidget);
    expect(find.text('Close with pickup'), findsNothing);
    expect(find.text('Edit open visit'), findsNothing);
    await tester.pumpWidget(const SizedBox.shrink());
    controller.dispose();
    context.dispose();
    access.dispose();
  });
  test('unconfirmed cancellation requires a fresh visit read before retry',
      () async {
    final context = selection();
    final service = FakeVisits()..failure = Exception('offline');
    final controller = VisitController(service, context);
    await controller.open('8');
    final existing = controller.selected!;
    const reason = {'reason': 'Customer canceled'};
    expect(await controller.finalize(existing, VisitLifecycle.cancel, reason),
        false);
    expect(controller.error, VisitError.unknownOutcome);
    expect(controller.reloadId, '8');
    expect(await controller.finalize(existing, VisitLifecycle.cancel, reason),
        false);
    expect(service.calls, 1);
    controller.dispose();
    context.dispose();
  });
  test('failed filters clear previous page and accept unassigned location ID',
      () async {
    final context = selection(), service = FakeVisits();
    final controller = VisitController(service, context);
    await controller.search();
    expect(controller.items, hasLength(1));
    controller.offset = 25;
    service.listFails = true;
    await controller.search(locationId: '99', status: 'closed');
    expect(service.requestedLocation, '99');
    expect(controller.items, isEmpty);
    expect(controller.offset, 0);
    expect(controller.error, VisitError.invalid);
    controller.dispose();
    context.dispose();
  });
  test('mismatched mutation response clears detail until explicit reload',
      () async {
    final context = selection(),
        service = FakeVisits()
          ..updateResult = visit(
              version: '2', customer: '9', complaint: 'Changed', odometer: 12);
    final controller = VisitController(service, context);
    await controller.open('8');
    expect(await controller.save(controller.selected!, 'Changed', 12, null),
        false);
    expect(controller.selected, isNull);
    expect(controller.reloadId, '8');
    expect(controller.error, VisitError.unknownOutcome);
    controller.dispose();
    context.dispose();
  });
  test('unknown mutation result requires explicit reload and is not replayed',
      () async {
    final context = selection(),
        service = FakeVisits()..failure = Exception('offline');
    final controller = VisitController(service, context);
    expect(await controller.open('8'), true);
    final value = controller.selected!;
    expect(await controller.save(value, 'Changed', 12, null), false);
    expect(service.calls, 1);
    expect(service.body, containsPair('version', '1'));
    expect(controller.reloadId, '8');
    expect(controller.error, VisitError.unknownOutcome);
    expect(await controller.save(value, 'Changed', 12, null), false);
    expect(service.calls, 1);
    service.failure = null;
    expect(await controller.open('8'), true);
    expect(controller.reloadId, isNull);
    controller.dispose();
    context.dispose();
  });
  test('context change fences in-flight mutation result', () async {
    final context = selection(),
        service = FakeVisits()..pending = Completer<Visit>();
    final controller = VisitController(service, context);
    await controller.open('8');
    final future = controller.save(controller.selected!, 'Changed', 12, null);
    context.reset();
    service.pending!.complete(visit(version: '2'));
    expect(await future, false);
    expect(controller.selected, isNull);
    controller.dispose();
    context.dispose();
  });
  testWidgets('list, actual location, pending slots and open edit',
      (tester) async {
    final context = selection(), service = FakeVisits();
    final controller = VisitController(service, context);
    await tester
        .pumpWidget(MaterialApp(home: VisitScreen(controller: controller)));
    await tester.pumpAndSettle();
    expect(find.textContaining('Alex · ABC'), findsOneWidget);
    await tester.tap(find.textContaining('Alex · ABC'));
    await tester.pumpAndSettle();
    expect(
        find.textContaining('Visit location: Location (#2)'), findsOneWidget);
    expect(
        find.text('Work and operations: not available yet.'), findsOneWidget);
    await tester.ensureVisible(find.text('Edit open visit'));
    await tester.tap(find.text('Edit open visit'));
    await tester.pumpAndSettle();
    await tester.enterText(
        find.widgetWithText(TextField, 'Complaint'), 'Changed');
    await tester.ensureVisible(find.text('Save'));
    await tester.tap(find.text('Save'));
    await tester.pumpAndSettle();
    expect(service.body, containsPair('version', '1'));
    expect(service.body, containsPair('complaint', 'Changed'));
    await tester.pumpWidget(const SizedBox());
    controller.dispose();
    context.dispose();
  });
  testWidgets('permission revocation clears detail and list cache',
      (tester) async {
    final context = selection(), service = FakeVisits(), access = FakeAccess();
    final controller = VisitController(service, context);
    await tester.pumpWidget(MaterialApp(
        home: VisitScreen(controller: controller, administration: access)));
    await tester.pumpAndSettle();
    await tester.tap(find.textContaining('Alex · ABC'));
    await tester.pumpAndSettle();
    expect(controller.selected, isNotNull);
    access.revoke('visit.read');
    await tester.pumpAndSettle();
    expect(controller.selected, isNull);
    expect(controller.items, isEmpty);
    expect(find.textContaining('Noise'), findsNothing);
    expect(find.text('Access denied.'), findsOneWidget);
    await tester.pumpWidget(const SizedBox());
    controller.dispose();
    context.dispose();
    access.dispose();
  });
  testWidgets('real visit route opens the supplied visit ID', (tester) async {
    final context = selection(), service = FakeVisits();
    final controller = VisitController(service, context);
    final session = MutableSession()
      ..context = const ActiveContext(tenant: 'Tenant', location: 'Location');
    final shell = ShellController.service(SessionService(session));
    await shell.load();
    await tester
        .pumpWidget(FoundationApp(controller: shell, visits: controller));
    tester
        .state<NavigatorState>(find.byType(Navigator))
        .pushNamed('/visits', arguments: '8');
    await tester.pumpAndSettle();
    expect(find.byType(VisitScreen), findsOneWidget);
    expect(controller.selected?.id, '8');
    await tester.pumpWidget(const SizedBox());
    controller.dispose();
    context.dispose();
    shell.dispose();
  });
  for (final entry
      in {'en': 'Visits', 'tr': 'Servis kayıtları', 'es': 'Visitas'}.entries) {
    testWidgets('${entry.key} visit screen is localized', (tester) async {
      final context = selection(),
          controller = VisitController(FakeVisits(), context);
      await tester.pumpWidget(MaterialApp(
        locale: Locale(entry.key),
        supportedLocales: const [Locale('en'), Locale('tr'), Locale('es')],
        localizationsDelegates: GlobalMaterialLocalizations.delegates,
        home: VisitScreen(controller: controller),
      ));
      await tester.pumpAndSettle();
      expect(find.text(entry.value), findsOneWidget);
      await tester.pumpWidget(const SizedBox());
      controller.dispose();
      context.dispose();
    });
  }
}

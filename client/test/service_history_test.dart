import 'dart:async';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_electric_client/service/service_history_service.dart';
import 'package:go_electric_client/service/staff_context_service.dart';
import 'package:go_electric_client/core/context.dart';
import 'package:go_electric_client/service/session_service.dart';
import 'package:go_electric_client/ui/app.dart';
import 'package:go_electric_client/ui/service_history_screen.dart';
import 'package:go_electric_client/ui_service/customer_controller.dart';
import 'package:go_electric_client/ui_service/service_history_controller.dart';
import 'package:go_electric_client/ui_service/shell_controller.dart';
import 'package:go_electric_client/ui_service/vehicle_controller.dart';
import 'package:go_electric_client/ui_service/visit_controller.dart';
import 'package:material_ui/material_ui.dart';
import 'customer_screen_test.dart' show ContactCustomerService;
import 'free_operation_widget_test.dart'
    show FreeService, freeDetail, TimelineRecorder;
import 'maintenance_operation_test.dart' show FakeTemplates;
import 'shell_test.dart' show MutableSession;
import 'vehicle_screen_test.dart' show FakeCustomers, FakeVehicles;
import 'visit_test.dart' as fixture;
import 'visit_timeline_widget_test.dart' show FakeTimeline;

final crossLocationVisit = HistoryVisit.fromJson({
  'id': '8',
  'version': '1',
  'locationId': '9',
  'locationName': 'North workshop',
  'customerId': '3',
  'customerName': 'Alex',
  'customerDeleted': false,
  'vehicleId': '4',
  'plate': 'ABC',
  'vehicleDeleted': true,
  'status': 'closed',
  'createdAt': '2026-11-26T08:30:00.123456Z',
  'closedAt': '2026-11-27T08:30:00.000000Z',
});

class FakeHistory implements ServiceHistoryService {
  Future<List<HistoryVisit>>? pending;
  Map<String, String>? query;
  HistorySubject? requestedSubject;
  String? requestedTenant, requestedLocation;

  @override
  Future<List<HistoryVisit>> visits(String tenant, String location,
      HistorySubject subject, Map<String, String> query) async {
    requestedTenant = tenant;
    requestedLocation = location;
    requestedSubject = subject;
    this.query = query;
    if (pending case final response?) return response;
    return subject.id == '3' ? [crossLocationVisit] : [];
  }

  @override
  Future<List<HistoryAssociation>> associations(String tenant, String location,
          HistorySubject subject, Map<String, String> query) async =>
      [
        HistoryAssociation.fromJson({
          'id': '6',
          'customerId': '3',
          'customerKind': 'person',
          'customerName': 'Alex',
          'customerDeleted': false,
          'vehicleId': '4',
          'plate': 'ABC',
          'vehicleDeleted': true,
          'validFrom': '2026-11-26T08:30:00.000000Z',
          'validTo': '2026-11-27T08:30:00.000000Z',
        }),
      ];
}

void main() {
  const subject = (kind: HistorySubjectKind.customer, id: '3');

  testWidgets(
      'history follows links outside the filtered page in both directions',
      (tester) async {
    final context = fixture.selection();
    final access = fixture.FakeAccess()
      ..permissions.addAll({'history.read', 'customer.read', 'vehicle.read'});
    final visits = fixture.FakeVisits()
      ..data = fixture.visit(location: '9', status: 'closed', lifecycle: {
        'closedAt': '2026-11-27T08:30:00.000000Z',
        'nextVisitIds': ['10'],
      })
      ..details['10'] = fixture.visit(location: '2', lifecycle: {
        'id': '10',
        'plate': 'NEW',
        'locationName': 'South workshop',
        'previousVisitId': '8',
        'transferReason': 'Continue diagnostics',
      });
    final controller = ServiceHistoryController(
        FakeHistory(), visits, context, subject, FakeTimeline());
    await tester.pumpWidget(MaterialApp(
      home: ServiceHistoryScreen(
        controller: controller,
        administration: access,
        subjectName: 'Alex',
      ),
    ));
    await tester.pumpAndSettle();

    Future<void> tap(String text) async {
      final item = find.text(text);
      await tester.ensureVisible(item);
      await tester.tap(item);
      await tester.pumpAndSettle();
    }

    await tap('Alex · ABC (deleted)');
    expect(find.text('Visit location: North workshop (#9)'), findsOneWidget);
    expect(controller.visits.single.visit.id, '8');
    await tap('Next linked visit: #10');
    expect(find.text('Visit location: South workshop (#2)'), findsOneWidget);
    expect(find.text('Transfer reason: Continue diagnostics'), findsOneWidget);
    expect(find.text('Alex · NEW (deleted)'), findsOneWidget);
    expect(find.text('Status: Open'), findsOneWidget);
    expect(find.text('Edit open visit'), findsNothing);
    await tap('Previous visit: #8');
    expect(find.text('Visit location: North workshop (#9)'), findsOneWidget);
    expect(find.text('Status: Closed'), findsOneWidget);
    await tap('Back to visits');
    expect(controller.detail, isNull);
    expect(controller.visits.single.visit.id, '8');
    await tester.pumpWidget(const SizedBox.shrink());
    access.dispose();
    context.dispose();
  });

  testWidgets(
      'history shows actual location and deleted reference, with read-only drill-down',
      (tester) async {
    final context = fixture.selection();
    final access = fixture.FakeAccess()
      ..permissions.addAll({'history.read', 'customer.read', 'vehicle.read'});
    final history = FakeHistory();
    final visits = fixture.FakeVisits()
      ..data = fixture.visit(location: '9', status: 'closed', lifecycle: {
        'closedAt': '2026-11-27T08:30:00.000000Z',
        'resultSummary': 'Service completed',
        'handovers': [
          {
            'kind': 'pickup',
            'personName': 'Collector',
            'personPhone': null,
            'createdAt': '2026-11-27T08:30:00.000000Z',
          },
        ],
      });
    final controller = ServiceHistoryController(
        history, visits, context, subject, FakeTimeline());
    final work = FreeService(visitId: '8')..free = freeDetail(visitId: '8');
    final visitController = VisitController(visits, context,
        maintenance: work, maintenanceTemplates: FakeTemplates());
    await tester.pumpWidget(MaterialApp(
      home: ServiceHistoryScreen(
        controller: controller,
        administration: access,
        subjectName: 'Alex',
        createMaintenance: (id) =>
            visitController.createMaintenancePanel(id, false),
      ),
    ));
    await tester.pumpAndSettle();
    expect(history.query, {'limit': '25', 'offset': '0'});
    expect(history.requestedTenant, '1');
    expect(history.requestedLocation, '2');
    expect(history.requestedSubject?.kind, HistorySubjectKind.customer);
    expect(history.requestedSubject?.id, '3');
    await tester.tap(find.text('Vehicle associations'));
    await tester.pumpAndSettle();
    expect(find.text('Alex · ABC (deleted)'), findsOneWidget);
    await tester.tap(find.widgetWithText(TextButton, 'Visits'));
    await tester.pumpAndSettle();
    expect(find.textContaining('North workshop (#9)'), findsOneWidget);
    expect(find.text('Alex · ABC (deleted)'), findsOneWidget);
    await tester.tap(find.text('Alex · ABC (deleted)'));
    await tester.pumpAndSettle();
    expect(find.text('Visit location: North workshop (#9)'), findsOneWidget);
    expect(find.textContaining('Collector'), findsOneWidget);
    expect(find.textContaining('Historical name'), findsWidgets);
    expect(find.text('Edit open visit'), findsNothing);
    final operation = find.text('Cabin repair');
    await tester.ensureVisible(operation);
    await tester.tap(operation);
    await tester.pumpAndSettle();
    expect(find.text('Adjusted latch'), findsOneWidget);
    expect(find.text('Edit operation'), findsNothing);
    expect(find.text('Add part'), findsNothing);
    access.revoke('history.read');
    await tester.pumpAndSettle();
    expect(find.text('Alex · ABC (deleted)'), findsNothing);
    expect(find.textContaining('Historical name'), findsNothing);
    await tester.pumpWidget(const SizedBox.shrink());
    visitController.dispose();
    access.dispose();
    context.dispose();
  });

  for (final (path, title, kind) in [
    ('/customers', 'Company', HistorySubjectKind.customer),
    ('/vehicles', 'GB / A-12', HistorySubjectKind.vehicle),
  ]) {
    testWidgets('$title opens history only with directory history access',
        (tester) async {
      final context = fixture.selection();
      final access = fixture.FakeAccess()..permissions.add('${kind.name}.read');
      final shell = ShellController.service(SessionService(MutableSession()
        ..context =
            const ActiveContext(tenant: 'Tenant', location: 'Location')));
      final customers = CustomerController(ContactCustomerService(), context);
      final vehicles =
          VehicleController(FakeVehicles(), FakeCustomers(), context);
      final history = FakeHistory();
      await shell.load();
      await tester.pumpWidget(FoundationApp(
        controller: shell,
        customers: customers,
        vehicles: vehicles,
        administration: access,
        serviceHistory: ServiceHistoryControllerFactory(
            history, fixture.FakeVisits(), TimelineRecorder(), context),
      ));
      tester.state<NavigatorState>(find.byType(Navigator)).pushNamed(path);
      await tester.pumpAndSettle();
      await tester.tap(find.text(title).first);
      await tester.pumpAndSettle();
      expect(find.text('Service history'), findsNothing);
      access.permissions.add('history.read');
      access.revoke('visit.update_open');
      await tester.pumpAndSettle();
      await tester.tap(find.text('Service history'));
      await tester.pumpAndSettle();
      expect(find.byType(ServiceHistoryScreen), findsOneWidget);
      expect(history.query, {'limit': '25', 'offset': '0'});
      expect(history.requestedSubject?.kind, kind);
      expect(history.requestedSubject?.id, '1');
      await tester.pumpWidget(const SizedBox.shrink());
      customers.dispose();
      vehicles.dispose();
      access.dispose();
      context.dispose();
      shell.dispose();
    });
  }

  test('a location change retires the history route and its pending response',
      () async {
    final context = fixture.selection();
    final response = Completer<List<HistoryVisit>>();
    final history = FakeHistory()..pending = response.future;
    final controller = ServiceHistoryController(
        history, fixture.FakeVisits(), context, subject, FakeTimeline());
    final request = controller.search(HistorySection.visits);
    context.reset();
    context.selection = const ContextSelection(
        ContextOption('1', 'Tenant'), ContextOption('9', 'North workshop'));
    response.complete([crossLocationVisit]);
    await request;
    expect(controller.contextCurrent, isFalse);
    expect(controller.visits, isEmpty);
    expect(controller.section, isNull);
    controller.dispose();
    context.dispose();
  });
}

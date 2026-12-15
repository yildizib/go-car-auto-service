import 'dart:async';
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:go_electric_client/ui/visit_screen.dart';
import 'package:go_electric_client/ui/maintenance_panel.dart';
import 'package:go_electric_client/ui_service/maintenance_panel_controller.dart';
import 'package:go_electric_client/service/maintenance_operation_service.dart';
import 'package:go_electric_client/ui_service/visit_controller.dart';
import 'maintenance_operation_test.dart' as maintenance;
import 'visit_test.dart' as visits;

class DelayedList extends maintenance.FakeService {
  final pending = Completer<List<MaintenanceOperation>>();
  @override
  Future<List<MaintenanceOperation>> list(
          String tenant, String location, String visit) =>
      pending.future;
}

class DeniedWithDelayedList extends DelayedList {
  @override
  Future<MaintenanceDetail> detail(String tenant, String location, String visit,
          String operation) async =>
      throw const ApiFailure(403, 'forbidden', 'request', '/path');
}

class InvalidTemplates extends maintenance.FakeTemplates {
  @override
  Future<Map<String, Object?>> request(
          String method, String path, String tenant, String location,
          [Map<String, Object?>? body]) async =>
      {'items': 'invalid'};
}

void main() {
  test('denied detail retires an in-flight list and clears protected data',
      () async {
    final service = DeniedWithDelayedList();
    final controller = MaintenancePanelController(
        service, maintenance.FakeTemplates(), '1', '2', '3', true);
    await controller.loadChoices();
    final list = controller.loadOperations();
    await controller.operation.load('5');
    expect(controller.denied, isTrue);
    expect(controller.choices, isEmpty);
    expect(controller.operation.detail, isNull);
    service.pending.complete([maintenance.makeDetail().operation]);
    await list;
    expect(controller.operations, isEmpty);
    expect(controller.loading, isFalse);
    controller.dispose();
  });

  test('malformed published choices are rejected without enabling selection',
      () async {
    final controller = MaintenancePanelController(
        maintenance.FakeService(), InvalidTemplates(), '1', '2', '3', true);
    await controller.loadChoices();
    expect(controller.choiceError, 0);
    expect(controller.choices, isEmpty);
    expect(controller.loadingChoices, isFalse);
    controller.dispose();
  });

  for (final (language, choice, suggestion, confirm, label) in [
    ('en', 'Service', 'Suggested', 'Confirm checklist', 'Brake'),
    ('tr', 'Bakım', 'Önerilen', 'Listeyi onayla', 'Fren'),
    ('es', 'Servicio', 'Sugerido', 'Confirmar lista', 'Freno'),
  ]) {
    testWidgets('published advisory and snapshots are localized in $language',
        (tester) async {
      final service = maintenance.FakeService();
      final templates = maintenance.FakeTemplates();
      await tester.pumpWidget(MaterialApp(
        locale: Locale(language),
        supportedLocales: const [Locale('en'), Locale('tr'), Locale('es')],
        localizationsDelegates: GlobalMaterialLocalizations.delegates,
        home: Scaffold(
          body: SingleChildScrollView(
            child: MaintenancePanel(
              createController: () => MaintenancePanelController(
                  service, templates, '1', '2', '3', true),
              mileage: 6000,
              canCreate: true,
              canUpdateOperation: true,
              canUpdateChecklist: true,
              writable: true,
            ),
          ),
        ),
      ));
      await tester.pumpAndSettle();
      expect(service.creates, 0);
      await tester.tap(find.byType(DropdownButtonFormField<String>));
      await tester.pumpAndSettle();
      expect(find.textContaining(suggestion), findsWidgets);
      await tester.tap(find.textContaining(choice).last);
      await tester.pumpAndSettle();
      await tester.tap(find.text(confirm));
      await tester.pumpAndSettle();
      expect(service.selectedRevision, '4');
      expect(find.text(label), findsOneWidget);
      await tester.pumpWidget(const SizedBox());
    });
  }
  testWidgets(
      'visit composition applies independent creation permissions and revocation',
      (tester) async {
    final context = visits.selection();
    final access = visits.FakeAccess()
      ..permissions
          .addAll({'operation.create', 'checklist.apply', 'checklist.update'});
    final service = maintenance.FakeService();
    final templates = maintenance.FakeTemplates();
    final visitsController = VisitController(visits.FakeVisits(), context,
        maintenance: service, maintenanceTemplates: templates);
    await tester.pumpWidget(MaterialApp(
        home: VisitScreen(
            controller: visitsController,
            administration: access,
            initialId: '8')));
    await tester.pumpAndSettle();
    expect(find.text('Service operations'), findsOneWidget);
    expect(find.text('Confirm checklist'), findsOneWidget);
    expect(find.text('Add free operation'), findsOneWidget);
    expect(templates.paths, ['/published?limit=25&offset=0']);
    expect(service.creates, 0);
    access.revoke('checklist.apply');
    await tester.pumpAndSettle();
    expect(find.text('Confirm checklist'), findsNothing);
    expect(find.text('Add free operation'), findsOneWidget);
    expect(find.text('Service operations'), findsOneWidget);
    await tester.pumpWidget(const SizedBox());
    visitsController.dispose();
    context.dispose();
  });

  testWidgets(
      'cross-location visit is readable but maintenance writes are hidden',
      (tester) async {
    final context = visits.selection();
    final access = visits.FakeAccess()
      ..permissions.addAll({
        'operation.create',
        'checklist.apply',
        'operation.update_open',
        'checklist.update'
      });
    final visitService = visits.FakeVisits()
      ..data = visits.visit(location: '9');
    final service = maintenance.FakeService();
    final templates = maintenance.FakeTemplates();
    final visitsController = VisitController(visitService, context,
        maintenance: service, maintenanceTemplates: templates);
    await tester.pumpWidget(MaterialApp(
        home: VisitScreen(
            controller: visitsController,
            administration: access,
            initialId: '8')));
    await tester.pumpAndSettle();
    expect(find.text('Service operations'), findsOneWidget);
    expect(find.text('Confirm checklist'), findsNothing);
    expect(find.text('Add free operation'), findsNothing);
    expect(templates.paths, isEmpty);
    await tester.pumpWidget(const SizedBox());
    visitsController.dispose();
    context.dispose();
  });

  testWidgets('session reset retires the visit panel and ignores a late read',
      (tester) async {
    final context = visits.selection();
    final access = visits.FakeAccess();
    final service = DelayedList();
    final visitsController = VisitController(visits.FakeVisits(), context,
        maintenance: service,
        maintenanceTemplates: maintenance.FakeTemplates());
    await tester.pumpWidget(MaterialApp(
        home: VisitScreen(
            controller: visitsController,
            administration: access,
            initialId: '8')));
    await tester.pump();
    expect(find.text('Service operations'), findsOneWidget);
    context.reset();
    await tester.pump();
    expect(find.text('Service operations'), findsNothing);
    service.pending.complete([maintenance.makeDetail().operation]);
    await tester.pumpAndSettle();
    expect(find.text('Maintenance #5'), findsNothing);
    expect(tester.takeException(), isNull);
    await tester.pumpWidget(const SizedBox());
    visitsController.dispose();
    context.dispose();
  });
}

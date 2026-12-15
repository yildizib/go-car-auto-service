import 'dart:async';
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:go_electric_client/service/maintenance_operation_service.dart';
import 'package:go_electric_client/ui/maintenance_operation_widget.dart';
import 'package:go_electric_client/ui/maintenance_panel.dart';
import 'package:go_electric_client/ui_service/maintenance_operation_controller.dart';
import 'package:go_electric_client/ui_service/maintenance_panel_controller.dart';
import 'package:go_electric_client/service/template_service.dart';

MaintenanceDetail makeDetail(
        {String id = '5', String version = '1', String note = 'original'}) =>
    MaintenanceDetail.fromJson({
      'operation': {
        'id': id,
        'visitId': '3',
        'version': version,
        'kind': 'maintenance',
        'templateRevisionId': '4',
        'note': note,
        'createdBy': '7',
        'createdAt': '2026-01-01T00:00:00Z',
        'updatedBy': null,
        'updatedAt': null,
      },
      'items': [
        {
          'id': '6',
          'version': '1',
          'status': 'pending',
          'labelTrSnapshot': 'Fren',
          'labelEnSnapshot': 'Brake',
          'labelEsSnapshot': 'Freno',
          'notApplicableReason': null,
          'createdBy': '7',
          'createdAt': '2026-01-01T00:00:00Z',
          'updatedBy': null,
          'updatedAt': null,
        }
      ],
    });

class FakeService implements MaintenanceOperationService {
  @override
  Future<List<OperationPart>> parts(
          String tenant, String location, String visit, String operation,
          {required int offset}) async =>
      [];

  @override
  Future<void> changePart(String tenant, String location, String visit,
      String operation, OperationPartInput? input,
      {OperationPart? existing}) async {}

  @override
  Future<void> voidOperation(String tenant, String location, String visit,
      String operation, String version) async {
    if (conflict) throw const ApiFailure(409, 'Conflict', '', '');
    voided = (operation, version);
  }

  @override
  void close() {}
  int creates = 0, updates = 0, reads = 0, itemWrites = 0;
  (String, String)? voided;
  List<MaintenanceOperation> availableOperations = [];
  bool conflict = false;
  bool networkFailure = false;
  String? selectedRevision;
  @override
  Future<MaintenanceDetail> createFree(String tenant, String location,
          String visit, FreeOperationContent content) =>
      throw UnimplementedError();

  @override
  Future<MaintenanceDetail> updateFree(
          String tenant,
          String location,
          String visit,
          String operation,
          String version,
          FreeOperationContent content) =>
      throw UnimplementedError();

  @override
  Future<MaintenanceDetail> create(String tenant, String location, String visit,
      String revision, String? note) async {
    creates++;
    selectedRevision = revision;
    return makeDetail();
  }

  @override
  Future<MaintenanceDetail> detail(
      String tenant, String location, String visit, String operation) async {
    reads++;
    if (networkFailure) throw const StaffNetworkException();
    return detailFixture;
  }

  MaintenanceDetail detailFixture = makeDetail();
  @override
  Future<List<MaintenanceOperation>> list(
          String tenant, String location, String visit) async =>
      availableOperations;
  @override
  Future<MaintenanceDetail> update(String tenant, String location, String visit,
      String operation, String version, String? note) async {
    updates++;
    if (conflict) throw const ApiFailure(409, 'conflict', 'request', '/path');
    return makeDetail();
  }

  @override
  Future<MaintenanceDetail> updateItem(
      String tenant,
      String location,
      String visit,
      String operation,
      String operationVersion,
      String item,
      String version,
      String status,
      String? reason) async {
    itemWrites++;
    return makeDetail();
  }
}

class DelayedService extends FakeService {
  final pending = Completer<MaintenanceDetail>();
  @override
  Future<MaintenanceDetail> detail(
          String tenant, String location, String visit, String operation) =>
      pending.future;
}

class SelectionService extends FakeService {
  final pending = <String, Completer<MaintenanceDetail>>{};
  String? writtenId, writtenVersion;
  @override
  Future<MaintenanceDetail> detail(
          String tenant, String location, String visit, String operation) =>
      (pending[operation] = Completer<MaintenanceDetail>()).future;
  @override
  Future<MaintenanceDetail> update(String tenant, String location, String visit,
      String operation, String version, String? note) async {
    updates++;
    writtenId = operation;
    writtenVersion = version;
    return makeDetail(id: operation, version: version);
  }
}

class FakeTemplates implements TemplateService {
  final List<String> paths = [];
  @override
  Future<Map<String, Object?>> request(
      String method, String path, String tenant, String location,
      [Map<String, Object?>? body]) async {
    paths.add(path);
    return {
      'items': [
        {
          'id': '4',
          'titleTr': 'Bakım',
          'titleEn': 'Service',
          'titleEs': 'Servicio',
          'suggestAtKm': 5000
        }
      ]
    };
  }
}

void main() {
  test('selection detaches old detail, fails closed and retries current id',
      () async {
    final service = SelectionService();
    final controller = MaintenanceOperationController(service, '1', '2', '3');
    final first = controller.load('5');
    service.pending['5']!.complete(makeDetail());
    await first;
    final second = controller.load('8');
    expect(controller.detail, isNull);
    await controller.saveNote('must not write');
    service.pending['8']!.completeError(const StaffNetworkException());
    await second;
    expect(controller.selectedOperationId, '8');
    expect(controller.detail, isNull);
    await controller.create('4', null);
    expect(service.updates, 0);
    expect(service.creates, 0);
    final retry = controller.load('8');
    service.pending['8']!.complete(makeDetail(id: '8', version: '7'));
    await retry;
    await controller.saveNote('new');
    expect(service.writtenId, '8');
    expect(service.writtenVersion, '7');
    controller.dispose();
  });

  test('late detail cannot replace newer selection', () async {
    final service = SelectionService();
    final controller = MaintenanceOperationController(service, '1', '2', '3');
    final first = controller.load('5');
    final second = controller.load('8');
    service.pending['8']!.complete(makeDetail(id: '8'));
    await second;
    service.pending['5']!.complete(makeDetail());
    await first;
    expect(controller.detail!.operation.id, '8');
    controller.dispose();
  });

  test('requires a reason and reloads after a stale write', () async {
    final service = FakeService();
    var refreshes = 0;
    final controller = MaintenanceOperationController(service, '1', '2', '3',
        onSaved: () => refreshes++);
    await controller.load('5');
    await controller.saveItem(
        controller.detail!.items.first, 'not_applicable', ' ');
    expect(service.itemWrites, 0);
    expect(controller.error, 400);
    service.conflict = true;
    service.detailFixture = makeDetail(version: '2', note: 'current');
    await controller.saveNote('old');
    expect(controller.stale, isTrue);
    expect(service.reads, 2);
    expect(controller.detail!.operation.version, '2');
    expect(controller.detail!.operation.note, 'current');
    expect(refreshes, 0);
    service.conflict = false;
    await controller.saveItem(controller.detail!.items.first, 'done', null);
    expect(service.itemWrites, 1);
    expect(refreshes, 1);
    controller.dispose();
  });

  test('reports network failures without treating stale data as reloaded',
      () async {
    final service = FakeService();
    final controller = MaintenanceOperationController(service, '1', '2', '3');
    await controller.load('5');
    service.conflict = true;
    service.networkFailure = true;
    await controller.saveNote('stale');
    expect(controller.stale, isTrue);
    expect(controller.error, 0);
    expect(controller.reloadRequired, isTrue);
    expect(controller.detail!.operation.version, '1');
    await controller.saveNote('must not retry');
    expect(service.updates, 1);
    controller.dispose();
  });

  test('retired controllers ignore late responses', () async {
    final service = DelayedService();
    final controller = MaintenanceOperationController(service, '1', '2', '3');
    final pending = controller.load('5');
    controller.dispose();
    service.pending.complete(makeDetail());
    await pending;
    expect(controller.detail, isNull);
  });

  test('published choices remain advisory and require explicit confirmation',
      () async {
    final service = FakeService();
    final templates = FakeTemplates();
    final panel =
        MaintenancePanelController(service, templates, '1', '2', '3', true);
    await panel.loadOperations();
    await panel.loadChoices();
    expect(templates.paths, ['/published?limit=25&offset=0']);
    expect(panel.choices.single.suggestAtKm, 5000);
    expect(service.creates, 0);
    await panel.operation.create(panel.choices.single.id, null);
    expect(service.selectedRevision, '4');
    expect(panel.operations.single.id, '5');
    panel.dispose();
  });

  testWidgets(
      'worker explicitly confirms a published revision and sees snapshots',
      (tester) async {
    final service = FakeService();
    final controller = MaintenanceOperationController(service, '1', '2', '3');
    await tester.pumpWidget(MaterialApp(
        home: Scaffold(
            body: SingleChildScrollView(
                child: MaintenanceOperationWidget(
      controller: controller,
      publishedChoices: const [
        PublishedMaintenanceChoice('4', 'Bakım', 'Service', 'Servicio',
            suggestAtKm: 5000)
      ],
      canCreate: true,
      canUpdateOperation: true,
      canUpdateChecklist: true,
      visitOpen: true,
    )))));
    expect(service.creates, 0);
    await tester.tap(find.byType(DropdownButtonFormField<String>));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Service (5000 km)').last);
    await tester.pumpAndSettle();
    await tester.tap(find.text('Confirm checklist'));
    await tester.pumpAndSettle();
    expect(service.selectedRevision, '4');
    expect(find.text('Brake'), findsOneWidget);
    expect(find.textContaining('7'), findsWidgets);
    expect(find.text('original'), findsOneWidget);
    await tester.pumpWidget(const SizedBox());
    controller.dispose();
  });

  testWidgets('operation void confirms the current version and removes detail',
      (tester) async {
    final service = FakeService()
      ..availableOperations = [makeDetail().operation];
    var refreshes = 0;
    await tester.pumpWidget(MaterialApp(
      home: Scaffold(
        body: SingleChildScrollView(
          child: MaintenancePanel(
            createController: () => MaintenancePanelController(
              service,
              FakeTemplates(),
              '1',
              '2',
              '3',
              false,
              onSaved: () => refreshes++,
            ),
            mileage: 100,
            canCreate: false,
            canUpdateOperation: false,
            canUpdateChecklist: false,
            writable: true,
            canVoidWork: true,
          ),
        ),
      ),
    ));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Maintenance #5'));
    await tester.pumpAndSettle();
    const title = 'Move operation to trash';
    await tester.ensureVisible(find.text(title));
    await tester.tap(find.text(title));
    await tester.pumpAndSettle();
    expect(service.voided, isNull);
    await tester.tap(find.widgetWithText(FilledButton, title));
    await tester.pumpAndSettle();
    expect(service.voided, ('5', '1'));
    expect(refreshes, 1);
    expect(find.text('Maintenance #5'), findsNothing);
    expect(find.text(title), findsNothing);
  });

  testWidgets('note and checklist permissions remain independent',
      (tester) async {
    final service = FakeService();
    final controller = MaintenanceOperationController(service, '1', '2', '3');
    await controller.load('5');
    await tester.pumpWidget(MaterialApp(
      home: Scaffold(
        body: SingleChildScrollView(
          child: MaintenanceOperationWidget(
            controller: controller,
            publishedChoices: const [],
            canCreate: false,
            canUpdateOperation: false,
            canUpdateChecklist: true,
            visitOpen: true,
          ),
        ),
      ),
    ));
    expect(find.text('Save note'), findsNothing);
    expect(find.text('Done'), findsOneWidget);
    await tester.tap(find.text('Done'));
    await tester.pumpAndSettle();
    expect(service.itemWrites, 1);
    expect(service.updates, 0);
    await tester.pumpWidget(const SizedBox());
    controller.dispose();
  });
}

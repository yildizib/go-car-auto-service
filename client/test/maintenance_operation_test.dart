import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:go_electric_client/service/maintenance_operation_service.dart';
import 'package:go_electric_client/ui/maintenance_operation_widget.dart';
import 'package:go_electric_client/ui_service/maintenance_operation_controller.dart';

MaintenanceDetail makeDetail(
        {String version = '1', String note = 'original'}) =>
    MaintenanceDetail.fromJson({
      'operation': {
        'id': '5',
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
  int creates = 0, updates = 0, reads = 0, itemWrites = 0;
  bool conflict = false;
  bool networkFailure = false;
  String? selectedRevision;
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
      [];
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

void main() {
  test('requires a reason and reloads after a stale write', () async {
    final service = FakeService();
    final controller = MaintenanceOperationController(service, '1', '2', '3');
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
    expect(controller.detail!.operation.version, '1');
    controller.dispose();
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
}

import 'dart:async';

import 'package:flutter_test/flutter_test.dart';
import 'package:go_electric_client/service/maintenance_operation_service.dart';
import 'package:go_electric_client/service/visit_media_service.dart';
import 'package:go_electric_client/service/visit_timeline_service.dart';
import 'package:go_electric_client/ui/maintenance_panel.dart';
import 'package:go_electric_client/ui_service/maintenance_panel_controller.dart';
import 'package:go_electric_client/ui_service/operation_media_controller.dart';
import 'package:go_electric_client/ui_service/visit_controller.dart';
import 'package:go_electric_client/ui_service/visit_timeline_controller.dart';
import 'package:material_ui/material_ui.dart';

import 'maintenance_operation_test.dart' as maintenance;
import 'operation_contribution_widget_test.dart' show Photos;
import 'visit_test.dart' as visits;

MaintenanceDetail freeDetail({
  String title = 'Cabin repair',
  String note = 'Adjusted latch',
  String version = '1',
  String visitId = '3',
  bool updated = false,
}) =>
    MaintenanceDetail.fromJson({
      'operation': {
        'id': '9',
        'visitId': visitId,
        'version': version,
        'kind': 'free',
        'title': title,
        'templateRevisionId': null,
        'note': note,
        'createdBy': '7',
        'createdAt': '2026-01-01T00:00:00Z',
        'updatedBy': updated ? '8' : null,
        'updatedAt': updated ? '2026-01-02T00:00:00Z' : null,
      },
      'items': [],
    });

class FreeService extends maintenance.FakeService {
  FreeService({this.visitId = '3'});

  final String visitId;
  MaintenanceDetail? free;
  Completer<MaintenanceDetail>? pendingCreate;
  final versions = <String>[];
  bool failCreate = false;
  @override
  Future<List<OperationPart>> parts(
          String tenant, String location, String visit, String operation,
          {required int offset}) async =>
      [];

  @override
  Future<List<MaintenanceOperation>> list(
          String tenant, String location, String visit) async =>
      [detailFixture.operation, if (free != null) free!.operation];

  @override
  Future<MaintenanceDetail> detail(
      String tenant, String location, String visit, String operation) async {
    if (operation == '9') return free!;
    return super.detail(tenant, location, visit, operation);
  }

  @override
  Future<MaintenanceDetail> createFree(String tenant, String location,
      String visit, FreeOperationContent content) async {
    creates++;
    expect((tenant, location, visit), ('1', '2', visitId));
    if (failCreate) throw const StaffNetworkException();
    if (pendingCreate != null) return pendingCreate!.future;
    return free =
        freeDetail(title: content.title, note: content.note, visitId: visitId);
  }

  @override
  Future<MaintenanceDetail> updateFree(
      String tenant,
      String location,
      String visit,
      String operation,
      String version,
      FreeOperationContent content) async {
    expect((tenant, location, visit, operation), ('1', '2', '3', '9'));
    versions.add(version);
    if (conflict) {
      free = freeDetail(
          title: 'Updated elsewhere',
          note: 'Server note',
          version: '2',
          updated: true);
      throw const ApiFailure(409, 'conflict', 'request', '/path');
    }
    return free = freeDetail(
        title: content.title, note: content.note, version: '3', updated: true);
  }
}

class EmptyOperationMedia extends Photos {
  @override
  VisitMediaService gallery(String operationId) => attached;
}

class TimelineRecorder implements VisitTimelineService {
  final filters = <(String?, String?)>[];

  @override
  Future<TimelinePage> list(String tenant, String location, String visit,
      {String? from, String? to, String? cursor}) async {
    filters.add((from, to));
    return TimelinePage.fromJson({'items': [], 'nextCursor': null});
  }

  @override
  Future<TimelineDetail> detail(
          String tenant, String location, String visit, String request) =>
      throw UnimplementedError();
}

Widget panel(
  FreeService service, {
  required double width,
  bool writable = true,
  String language = 'en',
  Key? key,
  OperationMediaController Function(String? operation)? media,
}) =>
    MaterialApp(
      locale: Locale(language),
      supportedLocales: const [Locale('en'), Locale('tr'), Locale('es')],
      localizationsDelegates: GlobalMaterialLocalizations.delegates,
      home: Scaffold(
        body: Center(
          child: SizedBox(
            width: width,
            child: SingleChildScrollView(
              child: MaintenancePanel(
                key: key,
                createController: () => MaintenancePanelController(
                    service, maintenance.FakeTemplates(), '1', '2', '3', false,
                    canCreateFree: true, createMedia: media),
                mileage: null,
                canCreate: false,
                canCreateFree: true,
                canUpdateOperation: true,
                canUpdateChecklist: false,
                writable: writable,
              ),
            ),
          ),
        ),
      ),
    );

void main() {
  testWidgets('selected operation mounts parts and media together',
      (tester) async {
    final context = visits.selection();
    final service = FreeService()..free = freeDetail();
    await tester.pumpWidget(panel(service,
        width: 340,
        media: (operation) => OperationMediaController(
            EmptyOperationMedia(), context, '3', operation)));
    await tester.pumpAndSettle();
    for (final title in ['Cabin repair', 'Maintenance #5']) {
      final choice = find.text(title).first;
      await tester.ensureVisible(choice);
      await tester.tap(choice);
      await tester.pumpAndSettle();
      expect(find.text('Replaced parts'), findsOneWidget);
      expect(find.text('Operation images'), findsOneWidget);
      expect(tester.takeException(), isNull);
    }
    await tester.pumpWidget(const SizedBox.shrink());
    context.dispose();
  });
  test('free content validates trimmed length boundaries', () {
    expect(FreeOperationContent.validate('title', ' \n '), isNull);
    expect(FreeOperationContent.validate(' ', 'note'), isNull);
    expect(FreeOperationContent.validate('a' * 121, 'note'), isNull);
    expect(FreeOperationContent.validate('title', 'a' * 5001), isNull);
    expect(FreeOperationContent.validate('title', 'note\u0000'), isNull);
    final valid = FreeOperationContent.validate(' ${'🔧' * 120} ', 'a' * 5000);
    expect(valid?.title.runes.length, 120);
    expect(valid?.note.length, 5000);
  });

  test('successful free writes refresh only an active visit timeline',
      () async {
    final context = visits.selection();
    final recorder = TimelineRecorder();
    final timeline = VisitTimelineController(recorder, context);
    final service = FreeService(visitId: '8')..failCreate = true;
    final visit = VisitController(visits.FakeVisits(), context,
        timeline: timeline,
        maintenance: service,
        maintenanceTemplates: maintenance.FakeTemplates());
    addTearDown(() {
      visit.dispose();
      context.dispose();
    });
    await visit.open('8');
    final panel = visit.createMaintenancePanel('8', false, canCreateFree: true);
    addTearDown(panel.dispose);
    const start = '2026-01-01T00:00:00Z';
    await timeline.list('8', start: start);
    final content = FreeOperationContent.validate('Repair', 'Note')!;
    panel.newOperation(free: true);
    await panel.operation.createFree(content);
    expect(recorder.filters, [(start, null)]);
    service.failCreate = false;
    await panel.operation.createFree(content);
    expect(service.creates, 1);
    await panel.refreshAfterFreeCreate();
    panel.newOperation(free: true);
    await panel.operation.createFree(content);
    expect(recorder.filters, [(start, null), (start, null)]);
    timeline.clear();
    panel.newOperation(free: true);
    await panel.operation.createFree(content);
    expect(recorder.filters, hasLength(2));
  });

  test('selected free detail cannot expose another visit', () async {
    final service = FreeService()..free = freeDetail(visitId: '4');
    final panel = MaintenancePanelController(
        service, maintenance.FakeTemplates(), '1', '2', '3', false);
    addTearDown(panel.dispose);
    await panel.loadOperations();
    expect(panel.operations.map((operation) => operation.id), ['5']);
    await panel.selectOperation(freeDetail().operation);
    expect(panel.operation.detail, isNull);
    expect(panel.operation.error, 0);
  });

  testWidgets(
      'mobile creation reviews content and checks the list after an uncertain save',
      (tester) async {
    final service = FreeService()..failCreate = true;
    await tester.pumpWidget(panel(service, width: 340));
    await tester.pumpAndSettle();
    final title = find.widgetWithText(TextFormField, 'Short title');
    final note = find.widgetWithText(TextFormField, 'Operation note');
    Future<void> tap(String label) async {
      final target = find.text(label);
      await tester.ensureVisible(target);
      await tester.tap(target);
      await tester.pumpAndSettle();
    }

    await tap('Add free operation');
    expect(find.text('Confirm checklist'), findsNothing);
    expect(tester.getTopLeft(title).dy, lessThan(tester.getTopLeft(note).dy));
    await tap('Review operation');
    expect(find.text('Enter a title of 1–120 characters.'), findsOneWidget);
    expect(find.text('Enter a note of 1–5000 characters.'), findsOneWidget);
    expect(service.creates, 0);
    await tester.enterText(title, '  Cabin repair ');
    await tester.enterText(note, ' Adjusted latch \n ');
    await tap('Review operation');
    expect(find.text('Cabin repair'), findsOneWidget);
    expect(find.text('Adjusted latch'), findsOneWidget);
    expect(service.creates, 0);
    await tap('Save operation');
    expect(find.text('Unable to save or load'), findsOneWidget);
    expect(find.text('Adjusted latch'), findsOneWidget);
    service.failCreate = false;
    final save = tester.widget<FilledButton>(
        find.widgetWithText(FilledButton, 'Save operation'));
    expect(save.onPressed, isNull);
    // The server may have saved the operation before the response was lost.
    service.free = freeDetail(note: 'Adjusted latch');
    await tap('Refresh operation list');
    expect(service.creates, 1);
    expect(find.text('Cabin repair'), findsOneWidget);
    await tap('Cabin repair');
    expect(find.text('Cabin repair'), findsNWidgets(2));
    expect(find.textContaining('Created by #7 ·'), findsOneWidget);
    expect(find.textContaining('Last updated by'), findsNothing);
    expect(find.text('Edit operation'), findsOneWidget);
  });

  testWidgets(
      'wide localized edit handles a conflict and refreshes the mixed list',
      (tester) async {
    final service = FreeService()
      ..free = freeDetail()
      ..conflict = true;
    await tester.pumpWidget(panel(service, width: 760, language: 'es'));
    await tester.pumpAndSettle();
    expect(find.text('Mantenimiento #5'), findsOneWidget);
    await tester.tap(find.text('Mantenimiento #5'));
    await tester.pumpAndSettle();
    expect(find.text('Freno'), findsOneWidget);
    expect(find.text('Hecho'), findsNothing);
    await tester.tap(find.text('Cabin repair'));
    await tester.pumpAndSettle();
    expect(find.text('Freno'), findsNothing);
    final title = find.widgetWithText(TextFormField, 'Título breve');
    final note = find.widgetWithText(TextFormField, 'Nota de operación');
    Future<void> edit(String value) async {
      await tester.tap(find.text('Editar operación'));
      await tester.pumpAndSettle();
      expect(tester.getTopLeft(title).dy, tester.getTopLeft(note).dy);
      expect(tester.getTopLeft(title).dx, lessThan(tester.getTopLeft(note).dx));
      await tester.enterText(title, value);
      await tester.tap(find.text('Revisar operación'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Guardar operación'));
      await tester.pumpAndSettle();
    }

    await edit('Conflicting edit');
    expect(service.versions, ['1']);
    expect(
        find.textContaining('Se cargaron los datos actuales'), findsOneWidget);
    expect(find.text('Updated elsewhere'), findsNWidgets(2));
    expect(find.text('Conflicting edit'), findsNothing);
    expect(find.textContaining('Última actualización por #8'), findsOneWidget);
    service.conflict = false;
    await edit('Final title');
    expect(service.versions, ['1', '2']);
    expect(find.text('Final title'), findsNWidgets(2));
    expect(find.text('Updated elsewhere'), findsNothing);
  });

  testWidgets(
      'a retired panel ignores a late create and read-only panels show detail',
      (tester) async {
    final previous = FreeService()..pendingCreate = Completer();
    await tester.pumpWidget(
        panel(previous, width: 760, key: const ValueKey('old context')));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Add free operation'));
    await tester.pumpAndSettle();
    await tester.enterText(
        find.widgetWithText(TextFormField, 'Short title'), 'Old title');
    await tester.enterText(
        find.widgetWithText(TextFormField, 'Operation note'), 'Old note');
    await tester.tap(find.text('Review operation'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Save operation'));
    await tester.pump();
    final current = FreeService()..free = freeDetail();
    await tester.pumpWidget(panel(current,
        width: 760, writable: false, key: const ValueKey('new context')));
    previous.pendingCreate!.complete(freeDetail(title: 'Old title'));
    await tester.pumpAndSettle();
    expect(find.text('Old title'), findsNothing);
    expect(find.text('Add free operation'), findsNothing);
    await tester.tap(find.text('Cabin repair'));
    await tester.pumpAndSettle();
    expect(find.text('Adjusted latch'), findsOneWidget);
    expect(find.text('Edit operation'), findsNothing);
    expect(tester.takeException(), isNull);
  });
}

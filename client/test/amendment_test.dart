import 'package:flutter_test/flutter_test.dart';
import 'package:go_electric_client/service/vehicle_service.dart';
import 'package:go_electric_client/service/visit_service.dart';
import 'package:go_electric_client/ui/vehicle_screen.dart';
import 'package:go_electric_client/ui/visit_screen.dart';
import 'package:go_electric_client/ui_service/vehicle_controller.dart';
import 'package:go_electric_client/ui_service/visit_controller.dart';
import 'package:material_ui/material_ui.dart';
import 'vehicle_screen_test.dart' as vehicles;
import 'visit_test.dart' as visits;

Future<void> tapAmendment(WidgetTester tester, String label) async {
  final control = find.text(label);
  await tester.ensureVisible(control);
  await tester.pumpAndSettle();
  await tester.tap(control);
  await tester.pumpAndSettle();
}

Future<void> amendmentText(
    WidgetTester tester, String label, String value) async {
  final field = find.widgetWithText(TextField, label);
  await tester.ensureVisible(field);
  await tester.enterText(field, value);
}

const _closedAt = '2026-11-27T08:30:00.000000Z';

Visit _closed(String version, String result) =>
    visits.visit(version: version, status: 'closed', lifecycle: {
      'closedAt': _closedAt,
      'resultSummary': result,
    });

class _AmendableVisits extends visits.FakeVisits {
  _AmendableVisits(this.conflict) {
    data = _closed('1', 'Original result');
  }
  final bool conflict;

  @override
  Future<AmendmentPreview> previewAmendment(String tenant, String location,
      String id, Map<String, Object?> body) async {
    expect(body, {'version': '1', 'resultSummary': ' Corrected result '});
    return AmendmentPreview.visit({
      'id': id,
      'version': body['version'],
      'currentResultSummary': data.resultSummary,
      'proposedResultSummary': 'Corrected result',
    });
  }

  @override
  Future<Visit> amend(String tenant, String location, String id,
      Map<String, Object?> value) async {
    calls++;
    body = value;
    if (conflict) {
      data = _closed('2', 'Concurrent result');
      throw const VisitException(409);
    }
    return data = _closed('2', 'Corrected result');
  }
}

class _AmendableVehicles extends vehicles.FakeVehicles {
  _AmendableVehicles(this.conflict);
  final bool conflict;
  int calls = 0;
  String version = '1', currentPlate = 'GB / A-12';

  @override
  Vehicle get vehicle => Vehicle.fromJson({
        'id': '1',
        'version': version,
        'plate': currentPlate,
        'status': 'active',
        'delivered': true,
      });

  @override
  Future<AmendmentPreview> previewAmendment(String tenant, String location,
      String id, Map<String, Object?> body) async {
    expect(body['version'], '1');
    expect((body['vehicle'] as Map)['plate'], ' GB / B-24 ');
    return AmendmentPreview.vehicle({
      'id': id,
      'version': body['version'],
      'currentVehicle': {'plate': currentPlate, 'status': 'active'},
      'proposedVehicle': {'plate': 'GB / B-24', 'status': 'active'},
    });
  }

  @override
  Future<Vehicle> amend(String tenant, String location, String id,
      Map<String, Object?> body) async {
    calls++;
    written = body;
    version = '2';
    currentPlate = conflict ? 'GB / C-36' : 'GB / B-24';
    if (conflict) throw const VehicleException(409);
    return vehicle;
  }
}

void main() {
  for (final conflict in [false, true]) {
    testWidgets(
        'closed visit comparison and ${conflict ? 'conflict' : 'submit'}',
        (tester) async {
      final context = visits.selection();
      final access = visits.FakeAccess()..permissions.add('visit.amend_closed');
      final service = _AmendableVisits(conflict);
      final controller = VisitController(service, context);
      await tester.pumpWidget(MaterialApp(
        home: VisitScreen(
            initialId: '8', controller: controller, administration: access),
      ));
      await tester.pumpAndSettle();
      await tapAmendment(tester, 'Amend closed visit');
      await amendmentText(tester, 'Result summary', ' Corrected result ');
      await tapAmendment(tester, 'Review amendment');
      expect(find.text('Result summary: Original result'), findsOneWidget);
      expect(find.text('Result summary: Corrected result'), findsOneWidget);
      expect(service.calls, 0);
      await tapAmendment(tester, 'Confirm amendment');
      expect(service.calls, 0);
      await amendmentText(tester, 'Amendment reason', ' Recording error ');
      await tapAmendment(tester, 'Confirm amendment');
      expect(service.calls, 1);
      expect(service.body, {
        'version': '1',
        'resultSummary': 'Corrected result',
        'reason': 'Recording error',
      });
      if (conflict) {
        expect(controller.error, VisitError.conflict);
        expect(controller.reloadId, '8');
        expect(find.text('Confirm amendment'), findsNothing);
        await tapAmendment(tester, 'Reload visit');
        expect(find.text('Result summary: Concurrent result'), findsOneWidget);
      } else {
        expect(controller.selected?.closedAt, _closedAt);
        expect(find.text('Result summary: Corrected result'), findsOneWidget);
        expect(find.text('Amendment saved and audited.'), findsOneWidget);
      }
      await tester.pumpWidget(const SizedBox.shrink());
      controller.dispose();
      access.dispose();
      context.dispose();
    });

    testWidgets(
        'delivered vehicle comparison and ${conflict ? 'conflict' : 'submit'}',
        (tester) async {
      final context = visits.selection();
      final access = visits.FakeAccess()
        ..permissions.addAll(['vehicle.read', 'vehicle.amend_delivered']);
      final service = _AmendableVehicles(conflict);
      final controller =
          VehicleController(service, vehicles.FakeCustomers(), context);
      await tester.pumpWidget(MaterialApp(
        home: VehicleScreen(controller: controller, administration: access),
      ));
      await tester.pumpAndSettle();
      await tapAmendment(tester, 'GB / A-12');
      await tapAmendment(tester, 'Amend delivered vehicle');
      await amendmentText(tester, 'Plate (free text)', ' GB / B-24 ');
      await tapAmendment(tester, 'Review amendment');
      expect(find.text('Plate (free text): GB / A-12'), findsOneWidget);
      expect(find.text('Plate (free text): GB / B-24'), findsOneWidget);
      expect(service.calls, 0);
      await amendmentText(tester, 'Amendment reason', ' Recording error ');
      await tapAmendment(tester, 'Confirm amendment');
      expect(service.calls, 1);
      expect(service.written?['version'], '1');
      expect(service.written?['reason'], 'Recording error');
      expect((service.written?['vehicle'] as Map)['plate'], 'GB / B-24');
      if (conflict) {
        expect(controller.error, VehicleError.conflict);
        expect(controller.reloadId, '1');
        expect(find.text('Confirm amendment'), findsNothing);
        await tapAmendment(tester, 'Reload vehicle');
        expect(find.text('GB / C-36'), findsOneWidget);
      } else {
        expect(controller.selected?.delivered, true);
        expect(find.text('GB / B-24'), findsOneWidget);
        expect(find.text('Amendment saved and audited.'), findsOneWidget);
      }
      await tester.pumpWidget(const SizedBox.shrink());
      controller.dispose();
      access.dispose();
      context.dispose();
    });
  }
}

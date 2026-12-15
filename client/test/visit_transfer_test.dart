import 'package:flutter_test/flutter_test.dart';
import 'package:go_electric_client/service/visit_service.dart';
import 'package:go_electric_client/service/staff_context_service.dart';
import 'package:go_electric_client/ui/visit_screen.dart';
import 'package:go_electric_client/ui_service/visit_controller.dart';
import 'package:material_ui/material_ui.dart';
import 'visit_test.dart' as fixture;

Future<void> tapTransferControl(WidgetTester tester, Finder finder) async {
  await tester.ensureVisible(finder);
  await tester.pumpAndSettle();
  await tester.tap(finder);
  await tester.pumpAndSettle();
}

Future<void> fillTransfer(WidgetTester tester) async {
  await tapTransferControl(tester, find.text('Transfer visit'));
  await tapTransferControl(
      tester, find.byType(DropdownButtonFormField<String>));
  await tapTransferControl(tester, find.text('Workshop').last);
  for (final (label, value) in [
    ('Transfer reason', ' Specialist equipment '),
    ('Result summary', ' Diagnostic complete '),
    ('Pickup person’s name', ' Driver '),
    ('Complaint', ' Continue diagnostics '),
    ('Odometer (km)', ' 12 '),
    ('Drop-off person’s name', ' Receiver '),
    ('Drop-off person’s phone', ' 123 '),
  ]) {
    final field = find.widgetWithText(TextField, label);
    await tester.ensureVisible(field);
    await tester.enterText(field, value);
  }
  await tapTransferControl(tester, find.text('Review'));
}

class _TransferVisits extends fixture.FakeVisits {
  @override
  Future<({Visit source, Visit destination})> transfer(String tenant,
      String location, String id, Map<String, Object?> value) async {
    calls++;
    body = value;
    if (failure != null) throw failure!;
    const time = '2026-11-27T08:30:00.000000Z';
    final source = fixture.visit(version: '2', status: 'closed', lifecycle: {
      'closedAt': time,
      'handovers': [
        {
          'kind': 'pickup',
          'personName': 'Driver',
          'personPhone': null,
          'createdAt': time,
        }
      ],
    });
    final destination = fixture.visit(location: '9', lifecycle: {
      'id': '10',
      'previousVisitId': '8',
      'transferReason': 'Specialist equipment',
      'handovers': [
        {
          'kind': 'dropoff',
          'personName': 'Receiver',
          'personPhone': '123',
          'createdAt': time,
        }
      ],
    });
    details['8'] = source;
    return (source: source, destination: destination);
  }
}

void main() {
  for (final conflict in [false, true]) {
    testWidgets(
        conflict
            ? 'transfer conflict requires source reload without replay'
            : 'transfer review sends one scoped request and opens the linked destination',
        (tester) async {
      final context = fixture.selection()
        ..locations.add(const ContextOption('9', 'Workshop'));
      final access = fixture.FakeAccess()
        ..permissions.addAll(['visit.close', 'visit.create']);
      final service = _TransferVisits()
        ..failure = conflict ? const VisitException(409) : null;
      final controller = VisitController(service, context);
      await tester.pumpWidget(MaterialApp(
        home: VisitScreen(
            controller: controller, administration: access, initialId: '8'),
      ));
      await tester.pumpAndSettle();

      await fillTransfer(tester);
      expect(find.text('Source location: Location (#2)'), findsOneWidget);
      expect(find.text('Destination location: Workshop (#9)'), findsOneWidget);
      expect(service.calls, 0);
      await tapTransferControl(tester, find.text('Confirm transfer'));
      expect(service.calls, 1);
      expect(service.body, {
        'version': '1',
        'destinationLocationId': '9',
        'reason': 'Specialist equipment',
        'resultSummary': 'Diagnostic complete',
        'pickupName': 'Driver',
        'intake': {
          'complaint': 'Continue diagnostics',
          'odometerKm': 12,
          'dropOffName': 'Receiver',
          'dropOffPhone': '123',
        },
      });
      if (conflict) {
        expect(controller.error, VisitError.conflict);
        expect(controller.reloadId, '8');
        expect(find.text('Confirm transfer'), findsNothing);
      } else {
        expect(controller.selected?.id, '10');
        expect(find.text('Visit location: Workshop (#9)'), findsOneWidget);
        expect(find.text('Status: Open'), findsOneWidget);
        await tapTransferControl(tester, find.text('Previous visit: #8'));
        expect(find.text('Visit location: Location (#2)'), findsOneWidget);
        expect(find.text('Status: Closed'), findsOneWidget);
        expect(find.text('Transfer visit'), findsNothing);
      }
      await tester.pumpWidget(const SizedBox.shrink());
      controller.dispose();
      access.dispose();
      context.dispose();
    });
  }
}

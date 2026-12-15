import 'dart:async';
import 'dart:typed_data';

import 'package:flutter_test/flutter_test.dart';
import 'package:go_electric_client/service/intake_camera_service.dart';
import 'package:go_electric_client/service/intake_service.dart';
import 'package:go_electric_client/service/staff_context_service.dart';
import 'package:go_electric_client/ui/intake_screen.dart';
import 'package:go_electric_client/ui_service/intake_controller.dart';
import 'package:go_electric_client/ui_service/staff_context_controller.dart';
import 'package:go_electric_client/ui_service/visit_media_controller.dart';
import 'package:material_ui/material_ui.dart';

import 'intake_test.dart'
    show FakeContext, FakeCustomers, FakeIntake, FakeVehicles;
import 'visit_media_controller_test.dart' show FakeMedia;
import 'visit_media_widget_test.dart' show Permissions, png, selection;

class CaptureCamera implements IntakeCameraService {
  CaptureCamera(this.candidate, {this.pending});
  final String? candidate;
  final Future<void>? pending;

  @override
  Future<({Uint8List bytes, String? candidate})?> photograph(
      IntakeCaptureField field) async {
    await pending;
    return (bytes: png, candidate: candidate);
  }
}

class CameraContext extends FakeContext {
  static const current = ContextSelection(
      ContextOption('1', 'Tenant'), ContextOption('2', 'Location'));
  ContextSelection? verified = current;
  int checks = 0;

  StaffContextController controller() =>
      StaffContextController(this)..selection = current;

  @override
  Future<ContextSelection> select(String tenant, String location) async {
    expect(tenant, current.tenant.id);
    expect(location, current.location.id);
    checks++;
    return verified ?? (throw const ContextException(ContextProblem.forbidden));
  }
}

class Captures extends FakeIntake {
  final confirmations = <Map<String, Object?>>[];
  bool failConfirmation = false;

  @override
  Future<void> confirmCapture(String tenant, String location, String visit,
      IntakeCaptureValue capture, String? assetId) async {
    expect(visit, '8');
    if (failConfirmation) throw const IntakeException(503);
    confirmations.add(capture.toJson(assetId));
  }
}

void main() {
  for (final outcome in ['unchanged', 'revoked', 'different location']) {
    test('camera resume checks $outcome access before exposing the image',
        () async {
      final scopes = CameraContext()
        ..verified = switch (outcome) {
          'revoked' => null,
          'different location' => const ContextSelection(
              ContextOption('1', 'Tenant'), ContextOption('7', 'Other')),
          _ => CameraContext.current,
        };
      final context = scopes.controller();
      final pending = Completer<void>();
      final controller = IntakeController(
        Captures(),
        FakeCustomers(),
        FakeVehicles(),
        context,
        camera: CaptureCamera('11', pending: pending.future),
      )..setCaptureAccess(confirm: true, photograph: true);
      addTearDown(context.dispose);
      addTearDown(controller.dispose);

      controller.chooseCustomer('3');
      controller.chooseVehicle('4');
      expect(await controller.resolveForReview(), isTrue);
      final photo = controller.photograph(IntakeCaptureField.odometer);
      await context.revalidate();
      expect(scopes.checks, 0);
      expect(controller.resolution?.vehicleId, '4');

      pending.complete();
      final result = await photo;
      expect(scopes.checks, 1);
      if (outcome == 'unchanged') {
        expect(result?.candidate, '11');
        expect(controller.resolution?.vehicleId, '4');
      } else {
        expect(result, isNull);
        expect(context.state, StaffContextView.forbidden);
        expect(controller.customerId, isNull);
        expect(controller.resolution, isNull);
      }
    });
  }

  test('OCR candidates are field-specific and odometer values stay bounded',
      () {
    expect(intakeCandidate(IntakeCaptureField.plate, 'AB-123-CD'), 'AB-123-CD');
    expect(intakeCandidate(IntakeCaptureField.vin, '1M8GDM9AXKP042788'),
        '1M8GDM9AXKP042788');
    expect(intakeCandidate(IntakeCaptureField.odometer, 'ODO 000010 KM'), '10');
    expect(intakeCandidate(IntakeCaptureField.odometer, '2147483648'), isNull);
    expect(intakeCandidate(IntakeCaptureField.vin, 'invalid'), isNull);
  });

  test('provenance follows confirmed intake and reuses the uploaded image',
      () async {
    final context = selection();
    final service = Captures()..failConfirmation = true;
    final uploads = FakeMedia();
    final controller = IntakeController(
      service,
      FakeCustomers(),
      FakeVehicles(),
      context,
      media: VisitMediaController(uploads, context),
      camera: CaptureCamera('11'),
    )..setCaptureAccess(confirm: true, photograph: true);
    addTearDown(context.dispose);
    addTearDown(controller.dispose);

    controller.chooseCustomer('3');
    controller.chooseVehicle('4');
    expect(await controller.resolveForReview(), isTrue);
    expect(
        controller.stageCapture(IntakeCaptureField.odometer, '10', '11', png),
        isTrue);
    expect(service.confirmations, isEmpty);
    expect(uploads.keys, isEmpty);
    expect(await controller.create({'odometerKm': 12}), isFalse);
    expect(service.calls, 0);
    expect(await controller.create({'odometerKm': 10}), isTrue);
    expect(controller.createdId, '8');
    expect(controller.hasPendingCaptures, isTrue);
    expect(uploads.keys, hasLength(1));

    uploads.fail = false;
    await controller.confirmCaptures();
    expect(controller.hasPendingCaptures, isTrue);
    expect(uploads.keys, [uploads.keys.first, uploads.keys.first]);

    service.failConfirmation = false;
    await controller.confirmCaptures();
    expect(controller.hasPendingCaptures, isFalse);
    expect(service.calls, 1);
    expect(uploads.keys, hasLength(2));
    expect(service.confirmations.first, {
      'fieldName': 'odometer',
      'decision': 'corrected',
      'confirmedValue': '10',
      'ocrCandidate': '11',
      'assetId': '5',
    });
  });

  testWidgets(
      'camera failure offers manual entry and stages the preview only on confirmation',
      (tester) async {
    final context = CameraContext().controller();
    final permissions = Permissions();
    final uploads = FakeMedia();
    final service = Captures();
    final controller = IntakeController(
      service,
      FakeCustomers(),
      FakeVehicles(),
      context,
      media: VisitMediaController(uploads, context),
      camera: CaptureCamera(null),
    );
    addTearDown(context.dispose);
    addTearDown(permissions.dispose);
    addTearDown(controller.dispose);
    await tester.pumpWidget(MaterialApp(
      home: IntakeScreen(controller: controller, administration: permissions),
    ));
    final scan = find.text('Scan odometer');
    await tester.ensureVisible(scan);
    await tester.tap(scan);
    await tester.pumpAndSettle();
    expect(find.text('No value was read. Enter it manually.'), findsOneWidget);
    expect(controller.capturedFields, isEmpty);
    await tester.enterText(find.byType(TextFormField), '10');
    await tester.tap(find.text('Use this value'));
    await tester.pumpAndSettle();
    expect(controller.capturedValue(IntakeCaptureField.odometer), '10');
    expect(service.confirmations, isEmpty);
    expect(uploads.keys, isEmpty);
    await tester.pumpWidget(const SizedBox());
  });
}

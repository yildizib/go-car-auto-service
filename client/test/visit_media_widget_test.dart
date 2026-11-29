import 'dart:async';
import 'dart:convert';
import 'dart:typed_data';

import 'package:crypto/crypto.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:material_ui/material_ui.dart';
import 'package:go_electric_client/facade/staff_auth_facade.dart';
import 'package:go_electric_client/facade/staff_auth_transport.dart';
import 'package:go_electric_client/facade/visit_media_facade.dart';
import 'package:go_electric_client/service/media_picker_service.dart';
import 'package:go_electric_client/service/staff_context_service.dart';
import 'package:go_electric_client/service/visit_media_service.dart';
import 'package:go_electric_client/ui/intake_screen.dart';
import 'package:go_electric_client/ui/visit_media_widget.dart';
import 'package:go_electric_client/ui/visit_screen.dart';
import 'package:go_electric_client/ui_service/intake_controller.dart';
import 'package:go_electric_client/ui_service/staff_context_controller.dart';
import 'package:go_electric_client/ui_service/visit_media_controller.dart';
import 'package:go_electric_client/ui_service/visit_controller.dart';
import 'package:go_electric_client/ui_service/tenant_administration_controller.dart';

import 'intake_test.dart'
    show FakeContext, FakeCustomers, FakeIntake, FakeVehicles, created;
import 'visit_media_transport_test.dart' show Store;
import 'visit_test.dart' show FakeVisits;

final png = base64Decode(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/aXcAAAAASUVORK5CYII=');

Map<String, Object?> mediaJson() => {
      'id': '9',
      'version': '1',
      'visitId': '8',
      'assetId': '10',
      'mimeType': 'image/png',
      'sizeBytes': png.length,
      'sha256': sha256.convert(png).toString(),
      'createdAt': '2026-11-29T12:30:00Z',
    };

StaffContextController selection() => StaffContextController(FakeContext())
  ..selection = const ContextSelection(
      ContextOption('1', 'Tenant'), ContextOption('2', 'Location'));

class Picker implements MediaPickerService {
  @override
  Future<Uint8List?> pick() async => png;
}

class WaitingPicker implements MediaPickerService {
  final result = Completer<Uint8List?>();
  @override
  Future<Uint8List?> pick() => result.future;
}

class Permissions extends ChangeNotifier
    implements TenantAdministrationController {
  final Set<String> grants = {
    'visit.read',
    'media.add',
    'visit.create',
    'customer.read',
    'vehicle.read',
    'appointment.read',
    'appointment.update'
  };
  @override
  bool allows(String permission) => grants.contains(permission);
  void revoke(String permission) {
    grants.remove(permission);
    notifyListeners();
  }

  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

class Uploads implements VisitMediaService {
  final calls = <String>[];
  final first = Completer<VisitMedia>();
  @override
  Future<VisitMedia> upload(
      String t, String l, String v, Uint8List bytes, String key) {
    calls.add(key);
    if (calls.length == 1) return first.future;
    return Future.value(VisitMedia.fromJson(mediaJson(), v));
  }

  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

void main() {
  testWidgets(
      'preview, remove, verified visit, upload state and same-key retry',
      (tester) async {
    final context = selection();
    final visits = FakeIntake()..pending = Completer();
    final uploads = Uploads();
    final permissions = Permissions();
    final media = VisitMediaController(uploads, context, picker: Picker());
    final intake = IntakeController(
        visits, FakeCustomers(), FakeVehicles(), context,
        media: media);
    await tester.pumpWidget(MaterialApp(
        home: IntakeScreen(
            controller: intake,
            appointmentId: '5',
            administration: permissions)));
    await tester.pumpAndSettle();
    await tester.ensureVisible(find.text('Add image'));
    await tester.tap(find.text('Add image'));
    await tester.pumpAndSettle();
    expect(find.text('Selected'), findsOneWidget);
    expect(find.byType(Image), findsOneWidget);
    final preview = tester.widget<Image>(find.byType(Image));
    expect(PaintingBinding.instance.imageCache.containsKey(preview.image),
        isFalse);
    await tester.tap(find.text('Remove'));
    await tester.pumpAndSettle();
    expect(media.selected, isEmpty);
    await tester.tap(find.text('Add image'));
    await tester.pumpAndSettle();
    await tester.enterText(
        find.widgetWithText(TextField, 'Odometer (km)'), '123');
    await tester.ensureVisible(find.text('Review intake'));
    await tester.tap(find.text('Review intake'));
    await tester.pumpAndSettle();
    expect(find.text('Selected'), findsOneWidget);
    await tester.ensureVisible(find.text('Confirm and open visit'));
    await tester.tap(find.text('Confirm and open visit'));
    await tester.pump();
    expect(visits.calls, 1);
    expect(uploads.calls, isEmpty);
    visits.pending!.complete(created(visits.body!));
    await tester.pump();
    expect(find.text('Visit opened: 8'), findsOneWidget);
    expect(find.text('Uploading…'), findsOneWidget);
    expect(uploads.calls, hasLength(1));
    uploads.first.completeError(Exception('connection lost'));
    await tester.pumpAndSettle();
    expect(find.text('Upload outcome unknown'), findsOneWidget);
    expect(uploads.calls, hasLength(1));
    await tester.tap(find.text('Retry image'));
    await tester.pumpAndSettle();
    expect(find.text('Uploaded'), findsOneWidget);
    expect(uploads.calls, [uploads.calls.first, uploads.calls.first]);
    expect(visits.calls, 1);
    await tester.pumpWidget(const SizedBox());
    intake.dispose();
    permissions.dispose();
    context.dispose();
  });

  testWidgets('permission revocation fences picker and disables review actions',
      (tester) async {
    final context = selection();
    final permissions = Permissions();
    final picker = WaitingPicker();
    final media = VisitMediaController(Uploads(), context, picker: picker);
    final intake = IntakeController(
        FakeIntake(), FakeCustomers(), FakeVehicles(), context,
        media: media);
    await tester.pumpWidget(MaterialApp(
        home: IntakeScreen(
            controller: intake,
            appointmentId: '5',
            administration: permissions)));
    await tester.pumpAndSettle();
    await tester.ensureVisible(find.text('Add image'));
    await tester.tap(find.text('Add image'));
    await tester.pump();
    permissions.revoke('media.add');
    await tester.pump();
    picker.result.complete(png);
    await tester.pumpAndSettle();
    expect(media.selected, isEmpty);
    await tester.enterText(
        find.widgetWithText(TextField, 'Odometer (km)'), '123');
    await tester.ensureVisible(find.text('Review intake'));
    await tester.tap(find.text('Review intake'));
    await tester.pumpAndSettle();
    expect(
        tester
            .widget<TextButton>(find.widgetWithText(TextButton, 'Add image'))
            .onPressed,
        isNull);
    await tester.pumpWidget(const SizedBox());
    intake.dispose();
    permissions.dispose();
    context.dispose();
  });

  testWidgets('authenticated gallery clears on context loss', (tester) async {
    final requests = <http.Request>[];
    final transport = StaffHttpTransport(Uri.parse('https://example.test'),
        client: MockClient((request) async {
      requests.add(request);
      if (request.url.path.endsWith('/content')) {
        return http.Response.bytes(png, 200,
            headers: {'content-type': 'image/png'});
      }
      return http.Response(
          jsonEncode({
            'items': [mediaJson()]
          }),
          200);
    }));
    final context = selection();
    final controller = VisitMediaController(
        VisitMediaService(
            VisitMediaFacade(StaffAuthFacade(transport, Store()), transport)),
        context);
    await tester.pumpWidget(MaterialApp(
        home: Scaffold(
            body: VisitMediaGallery(controller: controller, visitId: '8'))));
    expect(find.text('Load visit images'), findsOneWidget);
    await tester.runAsync(() => controller.load('8'));
    await tester.pumpAndSettle();
    expect(requests, hasLength(1));
    expect(find.byType(Image), findsNothing);
    expect(find.text('View image #9'), findsOneWidget);
    await tester.runAsync(() => controller.view('8', controller.items.single));
    await tester.pumpAndSettle();
    expect(find.byType(Image), findsOneWidget);
    expect(requests, hasLength(2));
    for (final request in requests) {
      expect(request.headers['authorization'], 'Bearer ${'A' * 43}');
      expect(request.headers['X-Tenant-Id'], '1');
      expect(request.headers['X-Location-Id'], '2');
      expect(request.followRedirects, false);
    }
    context.reset();
    await tester.pump();
    expect(find.byType(Image), findsNothing);
    expect(controller.items, isEmpty);
    expect(controller.viewedImage, isNull);
    await tester.pumpWidget(const SizedBox());
    controller.dispose();
    context.dispose();
    transport.close();
  });

  testWidgets('visit detail displays authorized media and revocation clears it',
      (tester) async {
    final requests = <http.Request>[];
    final transport = StaffHttpTransport(Uri.parse('https://example.test'),
        client: MockClient((request) async {
      requests.add(request);
      if (request.url.path.endsWith('/content')) {
        return http.Response.bytes(png, 200,
            headers: {'content-type': 'image/png'});
      }
      return http.Response(
          jsonEncode({
            'items': [mediaJson()]
          }),
          200);
    }));
    final context = selection();
    final permissions = Permissions()..revoke('media.add');
    final visits = VisitController(FakeVisits(), context);
    final media = VisitMediaController(
        VisitMediaService(
            VisitMediaFacade(StaffAuthFacade(transport, Store()), transport)),
        context);
    await tester.pumpWidget(MaterialApp(
      home: VisitScreen(
        controller: visits,
        media: media,
        administration: permissions,
        initialId: '8',
      ),
    ));
    await tester.pumpAndSettle();
    expect(find.byType(VisitMediaGallery), findsOneWidget);
    await tester.runAsync(() => media.load('8'));
    await tester.pumpAndSettle();
    expect(find.text('View image #9'), findsOneWidget);
    await tester.runAsync(() => media.view('8', media.items.single));
    await tester.pumpAndSettle();
    expect(find.byType(Image), findsOneWidget);
    expect(requests.map((r) => r.url.path), [
      '/api/v1/visits/8/media',
      '/api/v1/visits/8/media/9/content',
    ]);
    permissions.revoke('visit.read');
    await tester.pumpAndSettle();
    expect(find.byType(VisitMediaGallery), findsNothing);
    expect(media.items, isEmpty);
    expect(media.viewedImage, isNull);
    await tester.pumpWidget(const SizedBox());
    visits.dispose();
    media.dispose();
    permissions.dispose();
    context.dispose();
    transport.close();
  });

  testWidgets('gallery permission denial clears prior private images',
      (tester) async {
    var denied = false;
    final transport = StaffHttpTransport(Uri.parse('https://example.test'),
        client: MockClient((request) async {
      if (denied) {
        return http.Response(
            '{"statusCode":403,"message":"Forbidden","requestId":"00000000-0000-4000-8000-000000000001","path":"/api/v1/visits/8/media"}',
            403);
      }
      if (request.url.path.endsWith('/content')) {
        return http.Response.bytes(png, 200,
            headers: {'content-type': 'image/png'});
      }
      return http.Response(
          jsonEncode({
            'items': [mediaJson()]
          }),
          200);
    }));
    final context = selection();
    final controller = VisitMediaController(
        VisitMediaService(
            VisitMediaFacade(StaffAuthFacade(transport, Store()), transport)),
        context);
    await tester.pumpWidget(MaterialApp(
        home: Scaffold(
            body: VisitMediaGallery(controller: controller, visitId: '8'))));
    await tester.runAsync(() => controller.load('8'));
    await tester.pumpAndSettle();
    await tester.runAsync(() => controller.view('8', controller.items.single));
    await tester.pumpAndSettle();
    expect(find.byType(Image), findsOneWidget);
    denied = true;
    await tester.runAsync(() => controller.load('8'));
    await tester.pumpAndSettle();
    expect(find.byType(Image), findsNothing);
    expect(controller.items, isEmpty);
    expect(controller.viewedImage, isNull);
    await tester.pumpWidget(const SizedBox());
    controller.dispose();
    context.dispose();
    transport.close();
  });
}

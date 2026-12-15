import 'dart:typed_data';

import 'package:flutter_test/flutter_test.dart';
import 'package:go_electric_client/service/visit_media_service.dart';
import 'package:go_electric_client/ui/operation_media_widget.dart';
import 'package:go_electric_client/ui/operation_parts_widget.dart';
import 'package:go_electric_client/ui_service/operation_media_controller.dart';
import 'package:go_electric_client/ui_service/operation_parts_controller.dart';
import 'package:material_ui/material_ui.dart';

import 'maintenance_operation_test.dart' show FakeService;
import 'visit_media_widget_test.dart' show mediaJson, png, selection;

class Parts extends FakeService {
  final items = <OperationPart>[];
  int writes = 0;

  @override
  Future<List<OperationPart>> parts(
          String tenant, String location, String visit, String operation,
          {required int offset}) async =>
      List.of(items);

  @override
  Future<void> changePart(String tenant, String location, String visit,
      String operation, OperationPartInput? input,
      {OperationPart? existing}) async {
    expect((tenant, location, visit, operation), ('1', '2', '8', '9'));
    writes++;
    if (existing != null) items.remove(existing);
    if (input != null) {
      items.add(OperationPart.fromJson({
        ...input.toJson(),
        'id': '3',
        'operationId': operation,
        'version': '$writes',
      }, operation));
    }
  }
}

class Photos implements OperationMediaService {
  final attempts = <(String, String)>[];
  final attached = Gallery();
  final intake = VisitMedia.fromJson(mediaJson(), '8');
  bool blockVoid = true;

  @override
  Future<VisitMedia> createFree(String t, String l, String visit, String title,
      Uint8List bytes, String key) async {
    expect((t, l, visit), ('1', '2', '8'));
    expect(bytes, png);
    attempts.add((title, key));
    if (attempts.length == 1) throw const VisitMediaException(503);
    return VisitMedia.fromJson({...mediaJson(), 'operationId': '7'}, visit);
  }

  @override
  VisitMediaService gallery(String operationId) {
    expect(operationId, '7');
    return attached;
  }

  @override
  Future<List<VisitMedia>> list(String t, String l, String v) async => [intake];

  @override
  Future<Uint8List> content(
          String t, String l, String v, VisitMedia item) async =>
      png;

  @override
  Future<void> link(
      String t, String l, String v, String operation, String source) async {
    expect((operation, source), ('7', intake.id));
    attached.items.add(VisitMedia.fromJson(
        {...mediaJson(), 'id': '11', 'operationId': '7'}, '8'));
  }

  @override
  Future<void> voidLink(
      String t, String l, String v, String operation, VisitMedia link) async {
    expect((operation, link.id, link.version), ('7', '11', '1'));
    if (blockVoid) throw const VisitMediaException(409);
    attached.items.removeWhere((image) => image.id == link.id);
  }

  @override
  Future<VisitMedia> upload(
          String t, String l, String v, Uint8List bytes, String key) =>
      throw UnsupportedError('Use scoped operation gallery');
}

class Gallery implements VisitMediaService {
  final items = <VisitMedia>[];

  @override
  Future<List<VisitMedia>> list(String t, String l, String v) async =>
      List.of(items);

  @override
  Future<Uint8List> content(
          String t, String l, String v, VisitMedia item) async =>
      png;

  @override
  Future<VisitMedia> upload(
      String t, String l, String v, Uint8List bytes, String key) async {
    final image =
        VisitMedia.fromJson({...mediaJson(), 'operationId': '7'}, '8');
    items.add(image);
    return image;
  }
}

Widget frame(Widget child) => MaterialApp(
      home: Scaffold(body: SingleChildScrollView(child: child)),
    );

Future<void> tap(WidgetTester tester, Finder finder) async {
  await tester.ensureVisible(finder);
  await tester.tap(finder);
  await tester.pumpAndSettle();
}

void main() {
  for (final width in [360.0, 880.0]) {
    testWidgets('part form validation, update and confirmed void at $width',
        (tester) async {
      tester.view.physicalSize = Size(width, 800);
      tester.view.devicePixelRatio = 1;
      addTearDown(tester.view.resetPhysicalSize);
      addTearDown(tester.view.resetDevicePixelRatio);
      final service = Parts();
      await tester.pumpWidget(frame(OperationParts(
        createController: () =>
            OperationPartsController(service, '1', '2', '8', '9'),
        canEdit: true,
        canVoid: true,
      )));
      await tester.pumpAndSettle();
      await tap(tester, find.text('Add part'));
      await tester.enterText(
          find.widgetWithText(TextField, 'Part name'), 'Seal');
      await tester.enterText(find.widgetWithText(TextField, 'Quantity'), '0');
      await tap(tester, find.text('Save operation'));
      expect(service.writes, 0);
      expect(find.textContaining('positive quantity'), findsOneWidget);
      await tester.enterText(find.widgetWithText(TextField, 'Quantity'), '2,5');
      await tap(tester, find.text('Save operation'));
      expect(find.text('Seal × 2.5'), findsOneWidget);
      await tap(tester, find.byTooltip('Edit part'));
      await tester.enterText(find.widgetWithText(TextField, 'Quantity'), '1');
      await tap(tester, find.text('Save operation'));
      expect(find.text('Seal × 1'), findsOneWidget);
      await tap(tester, find.byTooltip('Remove part'));
      expect(service.writes, 2);
      await tap(tester, find.widgetWithText(FilledButton, 'Remove part'));
      expect(service.writes, 3);
      expect(find.text('Seal × 1'), findsNothing);
    });
  }

  testWidgets(
      'photo-only review retries the exact upload after an unknown result',
      (tester) async {
    final context = selection();
    addTearDown(context.dispose);
    final service = Photos();
    final controller = OperationMediaController(service, context, '8', null);
    controller.gallery.add(png);
    String? created;
    await tester.pumpWidget(frame(PhotoOnlyOperation(
      createController: () => controller,
      onCancel: () {},
      onCreated: (id) async => created = id,
    )));
    await tester.enterText(
        find.widgetWithText(TextField, 'Short title'), ' Photo inspection ');
    await tap(tester, find.text('Review operation'));
    expect(find.text('Photo inspection'), findsOneWidget);
    await tap(tester, find.text('Save operation'));
    expect(find.text('Upload outcome unknown'), findsOneWidget);
    expect(find.text('Back to editing'), findsNothing);
    expect(created, isNull);
    await tap(tester, find.text('Save operation'));
    expect(created, '7');
    expect(service.attempts, hasLength(2));
    expect(service.attempts.first, service.attempts.last);
    await tester.pumpWidget(const SizedBox.shrink());
  });

  testWidgets(
      'operation images support upload, private preview, linking and void',
      (tester) async {
    final context = selection();
    addTearDown(context.dispose);
    final service = Photos();
    final controller = OperationMediaController(service, context, '8', '7');
    controller.gallery.add(png);
    final states = <bool>[];
    await tester.pumpWidget(frame(OperationImages(
      createController: () => controller,
      canAdd: true,
      canVoid: true,
      onImages: states.add,
    )));
    await tester.pumpAndSettle();
    await tap(tester, find.text('Upload selected images'));
    expect(find.text('View image #9'), findsOneWidget);
    expect(controller.gallery.selected, isEmpty);
    await tap(tester, find.text('Link a visit image'));
    await tap(tester, find.text('Load visit images').last);
    await tap(tester, find.text('Link image'));
    await tap(tester, find.text('View image #11'));
    expect(controller.gallery.viewedImage, png);
    await tap(tester, find.text('Remove image link').last);
    await tap(tester, find.widgetWithText(FilledButton, 'Remove image link'));
    expect(find.textContaining('Image change rejected'), findsOneWidget);
    expect(find.text('View image #11'), findsOneWidget);
    service.blockVoid = false;
    await tap(tester, find.text('Remove image link').last);
    await tap(tester, find.widgetWithText(FilledButton, 'Remove image link'));
    expect(find.text('View image #11'), findsNothing);
    expect(service.attached.items.map((item) => item.id), ['9']);
    expect(states, contains(true));
    await tester.pumpWidget(const SizedBox.shrink());
  });
}

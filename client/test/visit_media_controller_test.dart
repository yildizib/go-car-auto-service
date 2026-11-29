import 'dart:async';
import 'dart:typed_data';

import 'package:flutter_test/flutter_test.dart';
import 'package:go_electric_client/service/staff_context_service.dart';
import 'package:go_electric_client/service/visit_media_service.dart';
import 'package:go_electric_client/service/media_picker_service.dart';
import 'package:go_electric_client/ui_service/staff_context_controller.dart';
import 'package:go_electric_client/ui_service/visit_media_controller.dart';

class FakeContext implements StaffContextService {
  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

class FakeMedia implements VisitMediaService {
  final keys = <String>[];
  Completer<VisitMedia>? pending;
  bool fail = true;

  @override
  Future<VisitMedia> upload(
      String t, String l, String v, Uint8List bytes, String key) async {
    keys.add(key);
    if (pending != null) return pending!.future;
    if (fail) throw Exception('uncertain');
    return result(v);
  }

  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

class PendingPicker implements MediaPickerService {
  final pending = Completer<Uint8List?>();
  int calls = 0;
  @override
  Future<Uint8List?> pick() {
    calls++;
    return pending.future;
  }
}

class PendingLists implements VisitMediaService {
  final lists = <String, Completer<List<VisitMedia>>>{};
  @override
  Future<List<VisitMedia>> list(String t, String l, String v) =>
      (lists[v] = Completer()).future;
  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

class PendingViews implements VisitMediaService {
  final pending = Completer<Uint8List>();
  @override
  Future<List<VisitMedia>> list(String t, String l, String v) async =>
      [result(v)];
  @override
  Future<Uint8List> content(String t, String l, String v, VisitMedia item) =>
      pending.future;
  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

VisitMedia result(String visit) => VisitMedia.fromJson({
      'id': '4',
      'version': '1',
      'visitId': visit,
      'assetId': '5',
      'mimeType': 'image/jpeg',
      'sizeBytes': 4,
      'sha256': 'a' * 64,
      'createdAt': '2026-11-29T12:30:00Z',
    }, visit);

void main() {
  test('unknown outcome retries only on request with the same key', () async {
    final context = StaffContextController(FakeContext())
      ..selection = const ContextSelection(
          ContextOption('1', 'Tenant'), ContextOption('2', 'Location'));
    final service = FakeMedia();
    final controller = VisitMediaController(service, context)
      ..add(Uint8List.fromList([255, 216, 255, 1]));
    final image = controller.selected.single;
    await controller.upload('3', image);
    expect(image.state, MediaUploadState.unknown);
    expect(service.keys, hasLength(1));
    service.fail = false;
    await controller.upload('3', image);
    expect(image.state, MediaUploadState.uploaded);
    expect(service.keys, [image.key, image.key]);
    await controller.upload('3', image);
    expect(service.keys, hasLength(2));
    controller.dispose();
    context.dispose();
  });

  test('context loss clears selected data and fences in-flight completion',
      () async {
    final context = StaffContextController(FakeContext())
      ..selection = const ContextSelection(
          ContextOption('1', 'Tenant'), ContextOption('2', 'Location'));
    final service = FakeMedia()..pending = Completer<VisitMedia>();
    final controller = VisitMediaController(service, context)
      ..add(Uint8List.fromList([255, 216, 255, 1]));
    final upload = controller.upload('3', controller.selected.single);
    context.reset();
    service.pending!.complete(result('3'));
    await upload;
    expect(controller.selected, isEmpty);
    expect(controller.items, isEmpty);
    controller.dispose();
    context.dispose();
  });

  test('revocation fences pending picker and picker is serialized', () async {
    final context = StaffContextController(FakeContext())
      ..selection = const ContextSelection(
          ContextOption('1', 'Tenant'), ContextOption('2', 'Location'));
    final picker = PendingPicker();
    final controller =
        VisitMediaController(FakeMedia(), context, picker: picker);
    final pending = controller.pick();
    await controller.pick();
    expect(picker.calls, 1);
    controller.setAccess(read: true, write: false);
    picker.pending.complete(Uint8List.fromList([255, 216, 255, 1]));
    await pending;
    expect(controller.selected, isEmpty);
    expect(controller.picking, isFalse);
    controller.dispose();
    context.dispose();
  });

  test('selection enforces count and combined byte budget', () {
    final context = StaffContextController(FakeContext())
      ..selection = const ContextSelection(
          ContextOption('1', 'Tenant'), ContextOption('2', 'Location'));
    final controller = VisitMediaController(FakeMedia(), context);
    final jpeg = Uint8List.fromList([255, 216, 255, 1]);
    for (var i = 0; i < 3; i++) {
      controller.add(jpeg);
    }
    expect(() => controller.add(jpeg), throwsFormatException);
    controller.clear();
    final large = Uint8List(VisitMediaController.maxSelectedBytes)
      ..setRange(0, 3, [255, 216, 255]);
    controller.add(large);
    expect(() => controller.add(jpeg), throwsFormatException);
    controller.dispose();
    context.dispose();
  });

  test('switching visits fences an earlier metadata response', () async {
    final context = StaffContextController(FakeContext())
      ..selection = const ContextSelection(
          ContextOption('1', 'Tenant'), ContextOption('2', 'Location'));
    final service = PendingLists();
    final controller = VisitMediaController(service, context);
    final first = controller.load('3');
    final second = controller.load('8');
    service.lists['8']!.complete([result('8')]);
    await second;
    service.lists['3']!.complete([result('3')]);
    await first;
    expect(controller.items.single.visitId, '8');
    expect(controller.galleryIsFor('8'), isTrue);
    controller.clearGallery();
    expect(controller.items, isEmpty);
    controller.dispose();
    context.dispose();
  });

  test('closing gallery fences a pending content response', () async {
    final context = StaffContextController(FakeContext())
      ..selection = const ContextSelection(
          ContextOption('1', 'Tenant'), ContextOption('2', 'Location'));
    final service = PendingViews();
    final controller = VisitMediaController(service, context);
    await controller.load('3');
    final view = controller.view('3', controller.items.single);
    controller.clearGallery();
    service.pending.complete(Uint8List.fromList([255, 216, 255, 1]));
    await view;
    expect(controller.viewedImage, isNull);
    expect(controller.items, isEmpty);
    controller.dispose();
    context.dispose();
  });
}

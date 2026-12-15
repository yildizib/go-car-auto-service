import 'dart:typed_data';

import '../core/api_contract.dart';
import '../core/visit_media.dart';
import '../facade/visit_media_facade.dart';
export '../core/visit_media.dart';

class VisitMediaException implements Exception {
  const VisitMediaException(this.statusCode);
  final int statusCode;
}

class VisitMediaService {
  VisitMediaService(this._facade, {String? operationId})
      : _operation = operationId;
  final VisitMediaFacade _facade;
  final String? _operation;
  Future<T> _run<T>(Future<T> Function() action) async {
    try {
      return await action();
    } on ApiFailure catch (e) {
      throw VisitMediaException(e.statusCode);
    }
  }

  Future<List<VisitMedia>> list(String t, String l, String v) =>
      _run(() => _facade.list(t, l, v, operation: _operation));
  Future<VisitMedia> upload(
          String t, String l, String v, Uint8List bytes, String key) =>
      _run(() => _facade.upload(t, l, v, bytes, key, operation: _operation));
  Future<Uint8List> content(String t, String l, String v, VisitMedia item) =>
      _run(() => _facade.content(t, l, v, item));
}

class OperationMediaService extends VisitMediaService {
  OperationMediaService(super.facade);

  VisitMediaService gallery(String operationId) =>
      VisitMediaService(_facade, operationId: operationId);

  Future<VisitMedia> createFree(String t, String l, String v, String title,
          Uint8List bytes, String key) =>
      _run(() => _facade.upload(t, l, v, bytes, key, freeTitle: title));

  Future<void> link(
          String t, String l, String v, String operation, String source) =>
      _run(() => _facade.changeOperationMedia(t, l, v, operation, source));

  Future<void> voidLink(
          String t, String l, String v, String operation, VisitMedia link) =>
      _run(() => _facade.changeOperationMedia(t, l, v, operation, link.id,
          version: link.version));
}

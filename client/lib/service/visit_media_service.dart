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
  VisitMediaService(this._facade);
  final VisitMediaFacade _facade;
  Future<T> _run<T>(Future<T> Function() action) async {
    try {
      return await action();
    } on ApiFailure catch (e) {
      throw VisitMediaException(e.statusCode);
    }
  }

  Future<List<VisitMedia>> list(String t, String l, String v) =>
      _run(() => _facade.list(t, l, v));
  Future<VisitMedia> upload(
          String t, String l, String v, Uint8List bytes, String key) =>
      _run(() => _facade.upload(t, l, v, bytes, key));
  Future<Uint8List> content(String t, String l, String v, VisitMedia item) =>
      _run(() => _facade.content(t, l, v, item));
}

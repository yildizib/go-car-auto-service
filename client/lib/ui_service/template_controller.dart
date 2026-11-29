import 'package:flutter/foundation.dart';

import '../service/template_service.dart';
import 'staff_context_controller.dart';

class TemplateController extends ChangeNotifier {
  TemplateController(this._service, this._context) {
    _selection = _context.selection;
    _context.addListener(_contextChanged);
  }
  final TemplateService _service;
  final StaffContextController _context;
  Object? _selection;
  int _generation = 0;
  bool _disposed = false;
  bool loading = false;
  String? error;
  List<Map<String, Object?>> templates = [];
  List<Map<String, Object?>> revisions = [];
  Map<String, Object?>? detail;
  int templateOffset = 0;
  int revisionOffset = 0;

  void _contextChanged() {
    if (identical(_selection, _context.selection)) return;
    _selection = _context.selection;
    _generation++;
    templates = [];
    revisions = [];
    detail = null;
    templateOffset = 0;
    revisionOffset = 0;
    loading = false;
    error = null;
    notifyListeners();
  }

  @override
  void dispose() {
    _disposed = true;
    _generation++;
    _context.removeListener(_contextChanged);
    super.dispose();
  }

  Future<Map<String, Object?>> _request(
    String method,
    String path, [
    Map<String, Object?>? body,
  ]) async {
    final selection = _context.selection;
    if (selection == null) throw StateError('Selection required');
    final result = await _service.request(
      method,
      path,
      selection.tenant.id,
      selection.location.id,
      body,
    );
    if (!identical(selection, _context.selection)) {
      throw StateError('Selection changed');
    }
    return result;
  }

  Future<bool> _run(Future<void> Function() work) async {
    final generation = _generation;
    loading = true;
    error = null;
    notifyListeners();
    try {
      await work();
      return true;
    } on TemplateException catch (e) {
      if (generation != _generation) return false;
      error = e.statusCode == 409
          ? 'Conflict: reload before saving.'
          : 'Request failed (${e.statusCode}).';
    } catch (_) {
      if (generation != _generation) return false;
      error = 'Unable to load templates.';
    } finally {
      if (!_disposed && generation == _generation) {
        loading = false;
        notifyListeners();
      }
    }
    return false;
  }

  List<Map<String, Object?>> _items(Map<String, Object?> result) =>
      (result['items'] as List)
          .map((e) => Map<String, Object?>.from(e as Map))
          .toList();

  Future<bool> list({int offset = 0}) {
    templates = [];
    revisions = [];
    detail = null;
    return _run(() async {
      final found = _items(await _request('GET', '?limit=25&offset=$offset'));
      templateOffset = offset;
      templates = found;
    });
  }

  Future<bool> listRevisions(String id, {int offset = 0}) {
    revisions = [];
    detail = null;
    return _run(() async {
      final found = _items(
          await _request('GET', '/$id/revisions?limit=25&offset=$offset'));
      revisionOffset = offset;
      revisions = found;
    });
  }

  Future<bool> show(String id) {
    detail = null;
    return _run(() async {
      detail = await _request('GET', '/revisions/$id');
    });
  }

  Future<bool> create(Map<String, Object?> body) => _run(() async {
        await _request('POST', '', body);
      });
  Future<bool> createRevision(String id, Map<String, Object?> body) =>
      _run(() async {
        await _request('POST', '/$id/revisions', body);
      });
  Future<bool> edit(String id, Map<String, Object?> body) => _run(() async {
        await _request('PATCH', '/revisions/$id', body);
      });
  Future<bool> transition(String id, String version, String action) =>
      _run(() async {
        await _request('POST', '/revisions/$id/$action', {'version': version});
      });
}

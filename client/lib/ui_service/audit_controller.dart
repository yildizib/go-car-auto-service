import 'package:flutter/foundation.dart';

import '../service/audit_service.dart';
import 'staff_context_controller.dart';

class AuditController extends ChangeNotifier {
  AuditController(this._service, this._context) {
    _selection = _context.selection;
    _context.addListener(_changed);
  }
  final AuditService _service;
  final StaffContextController _context;
  Object? _selection;
  int _generation = 0;
  int contextRevision = 0;
  bool _disposed = false;
  bool loading = false;
  String? error;
  List<Map<String, Object?>> items = [];
  Map<String, Object?>? detail;
  Map<String, String> filters = {};
  int offset = 0;

  void _changed() {
    if (identical(_selection, _context.selection)) return;
    _selection = _context.selection;
    contextRevision++;
    _generation++;
    items = [];
    detail = null;
    filters = {};
    offset = 0;
    error = null;
    loading = false;
    notifyListeners();
  }

  @override
  void dispose() {
    _disposed = true;
    _generation++;
    _context.removeListener(_changed);
    super.dispose();
  }

  Future<void> _run(
    String path,
    void Function(Map<String, Object?>) apply,
  ) async {
    final selection = _context.selection;
    if (selection == null) return;
    final generation = ++_generation;
    loading = true;
    error = null;
    notifyListeners();
    try {
      final result = await _service.get(
        path,
        selection.tenant.id,
        selection.location.id,
      );
      if (!_disposed &&
          generation == _generation &&
          identical(selection, _context.selection)) {
        apply(result);
      }
    } on AuditException catch (e) {
      if (!_disposed && generation == _generation) {
        error = e.statusCode == 403
            ? 'Access forbidden.'
            : 'Request failed (${e.statusCode}).';
      }
    } catch (_) {
      if (!_disposed && generation == _generation) {
        error = 'Unable to load audit events.';
      }
    } finally {
      if (!_disposed && generation == _generation) {
        loading = false;
        notifyListeners();
      }
    }
  }

  Future<void> list({Map<String, String>? query, int page = 0}) {
    filters = Map.of(query ?? filters);
    offset = page;
    detail = null;
    items = [];
    final params = <String, String>{
      ...filters,
      'limit': '25',
      'offset': '$page',
    };
    return _run('?${Uri(queryParameters: params).query}', (result) {
      items = (result['items'] as List)
          .map((item) => Map<String, Object?>.from(item as Map))
          .toList();
    });
  }

  Future<void> show(String id) {
    detail = null;
    items = [];
    return _run('/$id', (result) => detail = result);
  }
}

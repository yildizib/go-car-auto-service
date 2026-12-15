import 'package:flutter/foundation.dart';

import '../service/staff_context_service.dart';
import '../service/tenant_trash_service.dart';
import 'staff_context_controller.dart';

export '../service/tenant_trash_service.dart'
    show TrashEntry, TrashKind, TrashProblem;

class TenantTrashController extends ChangeNotifier {
  TenantTrashController(this._service, this._context)
      : _selection = _context.selection {
    _context.addListener(_selectionChanged);
  }

  final TenantTrashService _service;
  final StaffContextController _context;
  ContextSelection? _selection;
  int _generation = 0;
  TrashKind? kind;
  List<TrashEntry> items = [];
  TrashEntry? detail;
  TrashProblem? problem;
  int offset = 0;
  bool loading = false;

  void _selectionChanged() {
    if (identical(_selection, _context.selection)) return;
    _selection = _context.selection;
    _generation++;
    kind = null;
    items = [];
    detail = null;
    problem = null;
    offset = 0;
    loading = false;
    notifyListeners();
  }

  Future<void> list(TrashKind selected, {int page = 0}) {
    kind = selected;
    detail = null;
    items = [];
    offset = page;
    return _run((selection) async {
      final rows = await _service.list(selected, selection, page);
      return () => items = rows;
    });
  }

  Future<void> inspect(TrashKind selected, String id) {
    detail = null;
    return _run((selection) async {
      final entry = await _service.detail(selected, selection, id);
      return () => detail = entry;
    });
  }

  Future<void> restore() async {
    final selected = kind;
    final entry = detail;
    if (loading || selected == null || entry == null) return;
    final generation = _generation + 1;
    detail = null;
    await _run((selection) async {
      await _service.restore(selected, selection, entry);
      return () => items = [];
    });
    if (generation == _generation && problem == null) {
      await list(selected);
    }
  }

  Future<void> _run(
    Future<VoidCallback> Function(ContextSelection) work,
  ) async {
    final selection = _selection;
    final generation = ++_generation;
    problem = null;
    loading = selection != null;
    notifyListeners();
    if (selection == null) return;

    TrashProblem? failure;
    try {
      final apply = await work(selection);
      if (_generation == generation) apply();
    } on TrashServiceException catch (error) {
      failure = error.problem;
    } finally {
      if (_generation == generation) {
        loading = false;
        problem = failure;
        notifyListeners();
      }
    }
  }

  @override
  void dispose() {
    _generation++;
    _context.removeListener(_selectionChanged);
    super.dispose();
  }
}

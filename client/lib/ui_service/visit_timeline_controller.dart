import 'package:flutter/foundation.dart';

import '../service/visit_timeline_service.dart';
import 'staff_context_controller.dart';

enum TimelineError { forbidden, expired, invalid, unavailable }

class VisitTimelineController extends ChangeNotifier {
  VisitTimelineController(this._service, this._context) {
    _selection = _context.selection;
    _context.addListener(_contextChanged);
  }
  final VisitTimelineService _service;
  final StaffContextController _context;
  Object? _selection;
  int _generation = 0;
  bool _disposed = false, loading = false;
  String? visitId, from, to;
  int pageIndex = 0;
  final List<String?> _cursors = [];
  final List<TimelinePage> _pages = [];
  TimelineError? error;
  List<TimelineSummary> items = [];
  TimelineDetail? detail;
  bool get canNext => _pages.isNotEmpty && _pages[pageIndex].nextCursor != null;
  bool get canPrevious => pageIndex > 0;

  void _contextChanged() {
    if (identical(_selection, _context.selection)) return;
    _selection = _context.selection;
    clear();
  }

  void clear({bool notify = true}) {
    _generation++;
    visitId = from = to = null;
    pageIndex = 0;
    _cursors.clear();
    _pages.clear();
    items = [];
    detail = null;
    error = null;
    loading = false;
    if (!_disposed && notify) notifyListeners();
  }

  @override
  void dispose() {
    _disposed = true;
    _generation++;
    _context.removeListener(_contextChanged);
    super.dispose();
  }

  Future<void> _run(Future<void> Function(String, String, int) work) async {
    final selection = _context.selection;
    if (selection == null) {
      error = TimelineError.forbidden;
      notifyListeners();
      return;
    }
    final generation = ++_generation;
    loading = true;
    error = null;
    notifyListeners();
    try {
      await work(selection.tenant.id, selection.location.id, generation);
    } catch (e) {
      if (!_disposed && generation == _generation) {
        final status = e is TimelineException ? e.statusCode : 0;
        if (status == 401 || status == 403) {
          items = [];
          detail = null;
          _cursors.clear();
          _pages.clear();
          pageIndex = 0;
        }
        error = switch (status) {
          401 => TimelineError.expired,
          403 => TimelineError.forbidden,
          400 => TimelineError.invalid,
          _ => TimelineError.unavailable,
        };
      }
    } finally {
      if (!_disposed && generation == _generation) {
        loading = false;
        notifyListeners();
      }
    }
  }

  Future<void> list(String visit, {String? start, String? end}) {
    visitId = visit;
    from = start;
    to = end;
    detail = null;
    items = [];
    pageIndex = 0;
    _cursors.clear();
    _pages.clear();
    return _load(visit, null, 0);
  }

  Future<void> _load(String visit, String? cursor, int index) {
    return _run((tenant, location, generation) async {
      final result = await _service.list(
        tenant,
        location,
        visit,
        from: from,
        to: to,
        cursor: cursor,
      );
      if (!_disposed && generation == _generation) {
        if (index < _pages.length) {
          items = _pages[index].items;
        } else {
          _pages.add(result);
          _cursors.add(cursor);
          items = result.items;
        }
        pageIndex = index;
        detail = null;
      }
    });
  }

  Future<void> nextPage() {
    if (!canNext || visitId == null) return Future.value();
    return _load(visitId!, _pages[pageIndex].nextCursor, pageIndex + 1);
  }

  Future<void> previousPage() {
    if (!canPrevious || visitId == null) return Future.value();
    return _load(visitId!, _cursors[pageIndex - 1], pageIndex - 1);
  }

  void backToList() {
    detail = null;
    notifyListeners();
  }

  Future<void> show(String request) {
    final visit = visitId;
    if (visit == null) return Future.value();
    detail = null;
    return _run((tenant, location, generation) async {
      final result = await _service.detail(tenant, location, visit, request);
      if (!_disposed && generation == _generation) detail = result;
    });
  }
}

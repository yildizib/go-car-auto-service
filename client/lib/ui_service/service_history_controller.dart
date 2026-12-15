import 'package:flutter/foundation.dart';

import '../service/service_history_service.dart';
import '../service/visit_service.dart';
import '../service/visit_timeline_service.dart';
import 'staff_context_controller.dart';
import 'visit_timeline_controller.dart';

export '../service/service_history_service.dart'
    show HistorySubject, HistorySubjectKind, HistoryReference, HistoryVisit;
export '../service/visit_service.dart' show Visit, VisitHandover;

enum HistorySection { visits, associations }

enum HistoryError { expired, forbidden, notFound, invalid, unavailable }

class ServiceHistoryControllerFactory {
  ServiceHistoryControllerFactory(
      this._history, this._visits, this._timeline, this._context);

  final ServiceHistoryService _history;
  final VisitService _visits;
  final VisitTimelineService _timeline;
  final StaffContextController _context;

  ServiceHistoryController create(HistorySubject subject) =>
      ServiceHistoryController(_history, _visits, _context, subject,
          VisitTimelineController(_timeline, _context));
}

class ServiceHistoryController extends ChangeNotifier {
  ServiceHistoryController(
      this._history, this._visits, this._context, this.subject, this.timeline) {
    _selection = _context.selection;
    _context.addListener(_contextChanged);
  }

  static const _pageSize = 25;

  final ServiceHistoryService _history;
  final VisitService _visits;
  final StaffContextController _context;
  final HistorySubject subject;
  final VisitTimelineController timeline;
  late final Object? _selection;
  int _generation = 0;
  bool _disposed = false;
  bool loading = false;
  HistorySection? section;
  HistoryError? error;
  int offset = 0;
  Map<String, String> _filters = {};
  List<HistoryVisit> visits = [];
  List<HistoryAssociation> associations = [];
  HistoryVisit? opened;
  Visit? detail;
  bool get contextCurrent =>
      _selection != null && identical(_selection, _context.selection);

  bool get canNext =>
      offset < 1000000 &&
      (section == HistorySection.visits
              ? visits.length
              : associations.length) ==
          _pageSize;

  void _clear() {
    visits = [];
    associations = [];
    opened = null;
    detail = null;
    offset = 0;
    timeline.clear(notify: false);
  }

  void _contextChanged() {
    if (contextCurrent) return;
    clearAccess();
  }

  void clearAccess() {
    _generation++;
    _clear();
    section = null;
    _filters = {};
    loading = false;
    error = null;
    notifyListeners();
  }

  Future<void> search(HistorySection value, [Map<String, String>? filters]) {
    if (!contextCurrent) return Future.value();
    section = value;
    _filters = Map.of(filters ?? {});
    _clear();
    return _load(0);
  }

  Future<void> nextPage() async {
    if (!loading && canNext) await _load(offset + _pageSize);
  }

  Future<void> previousPage() async {
    if (!loading && offset > 0) await _load(offset - _pageSize);
  }

  Future<void> _load(int pageOffset) =>
      _run((tenant, location, generation) async {
        final query = {
          ..._filters,
          'limit': '$_pageSize',
          'offset': '$pageOffset',
        };
        if (section == HistorySection.visits) {
          final result =
              await _history.visits(tenant, location, subject, query);
          if (_current(generation)) visits = result;
        } else {
          final result =
              await _history.associations(tenant, location, subject, query);
          if (_current(generation)) associations = result;
        }
        if (_current(generation)) offset = pageOffset;
      });

  Future<void> open(HistoryVisit row) {
    if (!contextCurrent || !visits.contains(row)) return Future.value();
    opened = row;
    detail = null;
    return _run((tenant, location, generation) async {
      final result = await _visits.detail(tenant, location, row.visit.id);
      if (result.id != row.visit.id ||
          result.locationId != row.visit.locationId ||
          result.customerId != row.visit.customerId ||
          result.vehicleId != row.visit.vehicleId) {
        throw const FormatException('Mismatched history visit');
      }
      if (_current(generation)) detail = result;
    });
  }

  Future<void> openLinked(String id) {
    final current = detail;
    if (current == null || loading || !contextCurrent) return Future.value();
    final predecessor = current.previousVisitId == id;
    if (!predecessor && !current.nextVisitIds.contains(id)) {
      return Future.value();
    }
    return _run((tenant, location, generation) async {
      final result = await _visits.detail(tenant, location, id);
      final reciprocal = predecessor
          ? result.nextVisitIds.contains(current.id)
          : result.previousVisitId == current.id;
      if (result.id != id ||
          result.locationId == current.locationId ||
          result.customerId != current.customerId ||
          result.vehicleId != current.vehicleId ||
          !reciprocal) {
        throw const FormatException('Mismatched linked history visit');
      }
      if (_current(generation)) detail = result;
    });
  }

  void backToList() {
    _generation++;
    opened = null;
    detail = null;
    loading = false;
    error = null;
    timeline.clear(notify: false);
    notifyListeners();
  }

  bool _current(int generation) => !_disposed && _generation == generation;

  Future<void> _run(Future<void> Function(String, String, int) work) async {
    final selection = _context.selection;
    if (selection == null || !contextCurrent) {
      _clear();
      error = HistoryError.forbidden;
      notifyListeners();
      return;
    }
    final generation = ++_generation;
    loading = true;
    error = null;
    notifyListeners();
    try {
      await work(selection.tenant.id, selection.location.id, generation);
    } catch (exception) {
      if (_current(generation)) {
        final status = switch (exception) {
          ApiFailure() => exception.statusCode,
          VisitException() => exception.statusCode,
          _ => null,
        };
        if (status == 401 || status == 403 || status == 404 && opened == null) {
          _clear();
        }
        error = switch (status) {
          400 || 422 => HistoryError.invalid,
          401 => HistoryError.expired,
          403 => HistoryError.forbidden,
          404 => HistoryError.notFound,
          _ => HistoryError.unavailable,
        };
      }
    } finally {
      if (_current(generation)) {
        loading = false;
        notifyListeners();
      }
    }
  }

  @override
  void dispose() {
    _disposed = true;
    _context.removeListener(_contextChanged);
    timeline.dispose();
    super.dispose();
  }
}

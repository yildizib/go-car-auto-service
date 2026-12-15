import 'package:flutter/foundation.dart';
import '../service/staff_context_service.dart' show ContextOption;
import '../service/visit_service.dart';
import '../service/maintenance_operation_service.dart';
import '../service/template_service.dart';
import 'staff_context_controller.dart';
import 'visit_timeline_controller.dart';
import '../service/visit_media_service.dart';
import 'operation_media_controller.dart';
import 'maintenance_panel_controller.dart';
export '../service/visit_service.dart'
    show AmendmentPreview, Visit, VisitLifecycle;

enum VisitError {
  contextRequired,
  sessionExpired,
  forbidden,
  notFound,
  conflict,
  invalid,
  unavailable,
  unknownOutcome
}

class VisitController extends ChangeNotifier {
  VisitController(this._service, this._context,
      {this.timeline,
      this.maintenance,
      this.maintenanceTemplates,
      this.operationMedia}) {
    _context.addListener(_changed);
  }
  final VisitService _service;
  final StaffContextController _context;
  final VisitTimelineController? timeline;
  final MaintenanceOperationService? maintenance;
  final TemplateService? maintenanceTemplates;
  final OperationMediaService? operationMedia;
  List<Visit> items = [];
  Visit? selected;
  VisitError? error;
  String? reloadId, filterLocation, filterStatus, from, to;
  int offset = 0, revision = 0, _generation = 0;
  bool busy = false, mutating = false, _disposed = false;
  String get tenantName => _context.selection?.tenant.name ?? '—';
  String get locationName => _context.selection?.location.name ?? '—';
  String? get activeLocationId => _context.selection?.location.id;
  String? get activeTenantId => _context.selection?.tenant.id;
  bool get hasMaintenance =>
      maintenance != null && maintenanceTemplates != null;
  MaintenancePanelController createMaintenancePanel(
      String visit, bool canCreate,
      {bool canCreateFree = false}) {
    final selection = _context.selection;
    if (selection == null ||
        maintenance == null ||
        maintenanceTemplates == null) {
      throw StateError('Maintenance context unavailable');
    }
    final panelRevision = revision;
    void refreshTimeline() {
      final currentTimeline = timeline;
      if (!_disposed &&
          revision == panelRevision &&
          selected?.id == visit &&
          currentTimeline?.visitId == visit) {
        currentTimeline!
            .list(visit, start: currentTimeline.from, end: currentTimeline.to);
      }
    }

    final media = operationMedia;
    return MaintenancePanelController(maintenance!, maintenanceTemplates!,
        selection.tenant.id, selection.location.id, visit, canCreate,
        canCreateFree: canCreateFree,
        onFreeSaved: refreshTimeline,
        createMedia: media == null
            ? null
            : (id) => OperationMediaController(media, _context, visit, id,
                onSaved: refreshTimeline));
  }

  List<ContextOption> get locations => _context.locations;
  bool get canNext => items.length == 25 && offset < 1000000;
  String locationLabel(String id) {
    for (final location in locations) {
      if (location.id == id) return '${location.name} (#$id)';
    }
    return '#$id';
  }

  void _clear() {
    items = [];
    selected = null;
    reloadId = null;
    filterLocation = filterStatus = from = to = null;
    offset = 0;
    revision++;
  }

  void _changed() {
    _generation++;
    _clear();
    busy = false;
    error = null;
    notifyListeners();
  }

  void cancelPending() {
    if (mutating) return;
    _generation++;
    busy = false;
    notifyListeners();
  }

  void clearAccess() {
    timeline?.clear();
    _generation++;
    _clear();
    busy = false;
    error = VisitError.forbidden;
    notifyListeners();
  }

  @override
  void dispose() {
    _disposed = true;
    _generation++;
    _context.removeListener(_changed);
    timeline?.dispose();
    maintenance?.close();
    super.dispose();
  }

  bool _valid(String t, String l, int g) =>
      g == _generation &&
      _context.selection?.tenant.id == t &&
      _context.selection?.location.id == l;
  Future<bool> _run(Future<void> Function(String, String, int) work,
      {bool mutation = false, String? editId}) async {
    if (mutating || (mutation && busy)) return false;
    final selection = _context.selection;
    if (selection == null) {
      error = VisitError.contextRequired;
      notifyListeners();
      return false;
    }
    final generation = ++_generation;
    busy = true;
    if (mutation) mutating = true;
    error = null;
    notifyListeners();
    try {
      await work(selection.tenant.id, selection.location.id, generation);
      return generation == _generation &&
          identical(selection, _context.selection);
    } catch (e) {
      if (generation != _generation) return false;
      final status = e is VisitException ? e.statusCode : 0;
      if (status == 401 || status == 403) _clear();
      if (editId != null &&
          (status == 409 ||
              status == 404 ||
              mutation && (status == 0 || status >= 500))) {
        selected = null;
        reloadId = editId;
      }
      error = switch (status) {
        400 => VisitError.invalid,
        401 => VisitError.sessionExpired,
        403 => VisitError.forbidden,
        404 => VisitError.notFound,
        409 => VisitError.conflict,
        _ => mutation
            ? VisitError.unknownOutcome
            : e is FormatException
                ? VisitError.invalid
                : VisitError.unavailable,
      };
    } finally {
      if (mutation) mutating = false;
      if (generation == _generation) busy = false;
      if (!_disposed && (generation == _generation || mutation)) {
        notifyListeners();
      }
    }
    return false;
  }

  Future<void> search(
      {String? locationId, String? status, String? start, String? end}) async {
    if (mutating) return;
    filterLocation = locationId;
    filterStatus = status;
    from = start;
    to = end;
    items = [];
    offset = 0;
    await _page(0);
  }

  Future<void> _page(int next) async {
    await _run((t, l, g) async {
      final data = await _service.list(t, l,
          locationId: filterLocation,
          status: filterStatus,
          from: from,
          to: to,
          offset: next);
      if (_valid(t, l, g)) {
        items = data;
        offset = next;
      }
    });
  }

  Future<void> nextPage() async {
    if (canNext) await _page(offset + 25);
  }

  Future<void> previousPage() async {
    if (offset > 0) await _page(offset - 25);
  }

  Future<void> refreshList() => _page(offset);
  Future<bool> open(String id) => _run((t, l, g) async {
        final data = await _service.detail(t, l, id);
        if (data.id != id || data.complaint == null || data.handovers == null) {
          throw const FormatException('Invalid visit detail');
        }
        if (_valid(t, l, g)) {
          selected = data;
          reloadId = null;
        }
      });
  Future<bool> save(
      Visit existing, String complaint, int? odometerKm, String? reason) {
    if (!identical(existing, selected) ||
        existing.status != 'open' ||
        existing.locationId != activeLocationId ||
        reloadId != null) {
      return Future.value(false);
    }
    return _run((t, l, g) async {
      final data = await _service.update(t, l, existing.id, {
        'version': existing.version,
        'complaint': complaint,
        'odometerKm': odometerKm,
        'odometerUnavailableReason': reason,
      });
      if (data.id != existing.id ||
          data.locationId != existing.locationId ||
          data.customerId != existing.customerId ||
          data.vehicleId != existing.vehicleId ||
          data.status != 'open' ||
          data.complaint != complaint.trim() ||
          data.odometerKm != odometerKm ||
          data.odometerUnavailableReason !=
              (reason?.trim().isEmpty ?? true ? null : reason!.trim()) ||
          data.handovers == null ||
          BigInt.parse(data.version) <= BigInt.parse(existing.version)) {
        throw const FormatException('Invalid updated visit');
      }
      if (_valid(t, l, g)) {
        selected = data;
        reloadId = null;
      }
    }, mutation: true, editId: existing.id);
  }

  Future<bool> finalize(
      Visit existing, VisitLifecycle action, Map<String, String> fields) {
    if (!identical(existing, selected) ||
        existing.status != 'open' ||
        existing.locationId != activeLocationId ||
        reloadId != null) {
      return Future.value(false);
    }
    return _run((t, l, g) async {
      final data = await _service.finalize(t, l, existing.id, action, {
        ...fields,
        'version': existing.version,
      });
      final pickups = data.handovers
          ?.where((handover) => handover.kind == 'pickup')
          .toList();
      final validOutcome = switch (action) {
        VisitLifecycle.close => data.status == 'closed' &&
            data.closedAt != null &&
            data.resultSummary == fields['resultSummary'] &&
            data.pendingItemsReason == fields['pendingItemsReason'] &&
            pickups != null &&
            pickups.length == 1 &&
            pickups.single.personName == fields['pickupName'],
        VisitLifecycle.cancel => data.status == 'canceled' &&
            data.closedAt == null &&
            data.cancellationReason == fields['reason'] &&
            pickups != null &&
            pickups.isEmpty,
      };
      if (data.id != existing.id ||
          data.locationId != existing.locationId ||
          data.customerId != existing.customerId ||
          data.vehicleId != existing.vehicleId ||
          data.complaint == null ||
          BigInt.parse(data.version) <= BigInt.parse(existing.version) ||
          !validOutcome) {
        throw const FormatException('Invalid visit lifecycle result');
      }
      if (_valid(t, l, g)) {
        selected = data;
        reloadId = null;
        timeline?.clear();
      }
    }, mutation: true, editId: existing.id);
  }

  Future<bool> transfer(
      Visit existing, String destinationId, Map<String, Object?> fields) {
    if (!identical(existing, selected) ||
        existing.status != 'open' ||
        existing.locationId != activeLocationId ||
        destinationId == existing.locationId ||
        !locations.any((location) => location.id == destinationId) ||
        reloadId != null) {
      return Future.value(false);
    }
    return _run((t, l, g) async {
      final result = await _service.transfer(t, l, existing.id, {
        ...fields,
        'version': existing.version,
        'destinationLocationId': destinationId,
      });
      final (:source, :destination) = result;
      bool sameVehicleAndCustomer(Visit visit) =>
          visit.customerId == existing.customerId &&
          visit.vehicleId == existing.vehicleId;
      if (source.id != existing.id ||
          source.locationId != existing.locationId ||
          !sameVehicleAndCustomer(source) ||
          source.status != 'closed' ||
          source.closedAt == null ||
          BigInt.parse(source.version) <= BigInt.parse(existing.version) ||
          source.handovers?.any((handover) => handover.kind == 'pickup') !=
              true ||
          destination.id == existing.id ||
          destination.locationId != destinationId ||
          !sameVehicleAndCustomer(destination) ||
          destination.status != 'open' ||
          destination.previousVisitId != existing.id ||
          destination.transferReason != fields['reason'] ||
          destination.handovers
                  ?.any((handover) => handover.kind == 'dropoff') !=
              true) {
        throw const FormatException('Invalid visit transfer result');
      }
      if (_valid(t, l, g)) {
        selected = destination;
        reloadId = null;
        timeline?.clear();
        items = [];
      }
    }, mutation: true, editId: existing.id);
  }

  bool _canAmend(Visit visit) =>
      identical(visit, selected) &&
      visit.status == 'closed' &&
      visit.locationId == activeLocationId &&
      reloadId == null &&
      !busy;

  Future<AmendmentPreview?> previewAmendment(Visit visit, String result) async {
    if (!_canAmend(visit)) return null;
    AmendmentPreview? preview;
    final ok = await _run((t, l, _) async {
      final data = await _service.previewAmendment(t, l, visit.id, {
        'version': visit.version,
        'resultSummary': result,
      });
      if (data.id != visit.id || data.version != visit.version) {
        throw const FormatException('Mismatched visit amendment preview');
      }
      preview = data;
    }, editId: visit.id);
    return ok ? preview : null;
  }

  Future<bool> amend(Visit visit, AmendmentPreview preview, String reason) {
    if (!_canAmend(visit) ||
        preview.id != visit.id ||
        preview.version != visit.version) {
      return Future.value(false);
    }
    return _run((t, l, g) async {
      final data = await _service.amend(t, l, visit.id, {
        'version': preview.version,
        'resultSummary': preview.proposed['resultSummary'],
        'reason': reason,
      });
      if (data.id != visit.id ||
          data.status != 'closed' ||
          data.closedAt != visit.closedAt ||
          data.locationId != visit.locationId ||
          data.version == visit.version ||
          data.resultSummary != preview.proposed['resultSummary']) {
        throw const FormatException('Invalid amended visit');
      }
      if (_valid(t, l, g)) {
        timeline?.clear();
        selected = data;
      }
    }, mutation: true, editId: visit.id);
  }
}

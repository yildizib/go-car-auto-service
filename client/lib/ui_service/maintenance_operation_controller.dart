import 'package:flutter/foundation.dart';
import '../service/maintenance_operation_service.dart';

class MaintenanceOperationController extends ChangeNotifier {
  MaintenanceOperationController(
      this._service, this.tenant, this.location, this.visit);
  final MaintenanceOperationService _service;
  final String tenant, location, visit;
  MaintenanceDetail? detail;
  String? selectedOperationId;
  bool busy = false, stale = false, reloadRequired = false;
  int? error;
  bool _disposed = false;
  int _generation = 0;

  void clearProtectedData() {
    _generation++;
    detail = null;
    selectedOperationId = null;
    busy = false;
    reloadRequired = false;
    stale = false;
    _notify();
  }

  Future<void> load(String operation) async {
    final generation = ++_generation;
    selectedOperationId = operation;
    detail = null;
    reloadRequired = false;
    stale = false;
    busy = true;
    error = null;
    _notify();
    try {
      final result = await _service.detail(tenant, location, visit, operation);
      if (_disposed || generation != _generation) return;
      if (result.operation.id != operation) {
        error = 0;
        return;
      }
      detail = result;
      reloadRequired = false;
    } on ApiFailure catch (e) {
      if (_disposed || generation != _generation) return;
      error = e.statusCode;
      if (e.statusCode == 401 || e.statusCode == 403) detail = null;
    } on StaffNetworkException {
      if (_disposed || generation != _generation) return;
      error = 0;
    } on StaffProtocolException {
      if (_disposed || generation != _generation) return;
      error = 0;
    } on FormatException {
      if (_disposed || generation != _generation) return;
      detail = null;
      error = 401;
    } finally {
      if (!_disposed && generation == _generation) {
        busy = false;
        _notify();
      }
    }
  }

  Future<void> create(String revision, String? note) async {
    if (selectedOperationId != null) return;
    await _write(
        () => _service.create(tenant, location, visit, revision, note));
  }

  Future<void> saveNote(String? note) async {
    final current = detail;
    if (current == null) return;
    await _write(() => _service.update(tenant, location, visit,
        current.operation.id, current.operation.version, note));
  }

  Future<void> saveItem(
      MaintenanceItem item, String state, String? reason) async {
    final current = detail;
    if (current == null) return;
    if (state == 'not_applicable' &&
        (reason == null || reason.trim().isEmpty)) {
      error = 400;
      _notify();
      return;
    }
    await _write(() => _service.updateItem(
        tenant,
        location,
        visit,
        current.operation.id,
        current.operation.version,
        item.id,
        item.version,
        state,
        reason));
  }

  Future<void> _write(Future<MaintenanceDetail> Function() action) async {
    if (busy || reloadRequired || _disposed) return;
    final generation = ++_generation;
    busy = true;
    stale = false;
    error = null;
    _notify();
    try {
      final result = await action();
      if (_disposed || generation != _generation) return;
      if (selectedOperationId != null &&
          result.operation.id != selectedOperationId) {
        detail = null;
        reloadRequired = true;
        error = 0;
        return;
      }
      selectedOperationId = result.operation.id;
      detail = result;
    } on ApiFailure catch (e) {
      if (_disposed || generation != _generation) return;
      if (e.statusCode == 409 && detail != null) {
        stale = true;
        reloadRequired = true;
        try {
          final result = await _service.detail(
              tenant, location, visit, detail!.operation.id);
          if (_disposed || generation != _generation) return;
          if (result.operation.id != selectedOperationId) {
            detail = null;
            error = 0;
            return;
          }
          detail = result;
          reloadRequired = false;
        } on ApiFailure catch (reload) {
          if (_disposed || generation != _generation) return;
          error = reload.statusCode;
          if (reload.statusCode == 401 || reload.statusCode == 403) {
            detail = null;
          }
        } on StaffNetworkException {
          if (_disposed || generation != _generation) return;
          error = 0;
        } on StaffProtocolException {
          if (_disposed || generation != _generation) return;
          error = 0;
        } on FormatException {
          if (_disposed || generation != _generation) return;
          detail = null;
          error = 401;
        }
      } else {
        error = e.statusCode;
        if (e.statusCode == 401 || e.statusCode == 403) detail = null;
      }
    } on StaffNetworkException {
      if (_disposed || generation != _generation) return;
      error = 0;
    } on StaffProtocolException {
      if (_disposed || generation != _generation) return;
      error = 0;
    } on FormatException {
      if (_disposed || generation != _generation) return;
      detail = null;
      error = 401;
    } finally {
      if (!_disposed && generation == _generation) {
        busy = false;
        _notify();
      }
    }
  }

  void _notify() {
    if (!_disposed) notifyListeners();
  }

  @override
  void dispose() {
    _disposed = true;
    _generation++;
    super.dispose();
  }
}

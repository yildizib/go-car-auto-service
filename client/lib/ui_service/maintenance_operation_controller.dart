import 'package:flutter/foundation.dart';
import '../service/maintenance_operation_service.dart';

class MaintenanceOperationController extends ChangeNotifier {
  MaintenanceOperationController(
      this._service, this.tenant, this.location, this.visit);
  final MaintenanceOperationService _service;
  final String tenant, location, visit;
  MaintenanceDetail? detail;
  bool busy = false, stale = false;
  int? error;
  bool _disposed = false;

  Future<void> load(String operation) async {
    busy = true;
    error = null;
    _notify();
    try {
      detail = await _service.detail(tenant, location, visit, operation);
    } on ApiFailure catch (e) {
      error = e.statusCode;
    } on StaffNetworkException {
      error = 0;
    } on StaffProtocolException {
      error = 0;
    } finally {
      busy = false;
      _notify();
    }
  }

  Future<void> create(String revision, String? note) async {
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
    if (busy) return;
    busy = true;
    stale = false;
    error = null;
    _notify();
    try {
      detail = await action();
    } on ApiFailure catch (e) {
      if (e.statusCode == 409 && detail != null) {
        stale = true;
        try {
          detail = await _service.detail(
              tenant, location, visit, detail!.operation.id);
        } on ApiFailure catch (reload) {
          error = reload.statusCode;
        } on StaffNetworkException {
          error = 0;
        } on StaffProtocolException {
          error = 0;
        }
      } else {
        error = e.statusCode;
      }
    } on StaffNetworkException {
      error = 0;
    } on StaffProtocolException {
      error = 0;
    } finally {
      busy = false;
      _notify();
    }
  }

  void _notify() {
    if (!_disposed) notifyListeners();
  }

  @override
  void dispose() {
    _disposed = true;
    super.dispose();
  }
}

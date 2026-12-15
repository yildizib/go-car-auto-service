import 'package:flutter/foundation.dart';
import '../service/maintenance_operation_service.dart';

export '../service/maintenance_operation_service.dart'
    show FreeOperationContent;

class MaintenanceOperationController extends ChangeNotifier {
  MaintenanceOperationController(
      this._service, this.tenant, this.location, this.visit,
      {this.onSaved, this.onVoided});
  final MaintenanceOperationService _service;
  final VoidCallback? onSaved;
  final ValueChanged<String>? onVoided;
  final String tenant, location, visit;
  MaintenanceDetail? detail;
  String? selectedOperationId;
  String? _selectedKind;
  bool busy = false, stale = false, reloadRequired = false;
  int? error;
  bool _disposed = false;
  int _generation = 0;

  void clearProtectedData() {
    _generation++;
    detail = null;
    selectedOperationId = null;
    _selectedKind = null;
    busy = false;
    reloadRequired = false;
    stale = false;
    _notify();
  }

  Future<void> load(String operation, {String? kind}) async {
    if (_disposed) return;
    final generation = ++_generation;
    selectedOperationId = operation;
    _selectedKind = kind;
    detail = null;
    reloadRequired = false;
    stale = false;
    busy = true;
    error = null;
    _notify();
    try {
      final result = await _service.detail(tenant, location, visit, operation);
      if (_disposed || generation != _generation) return;
      if (!_matchesSelection(result)) {
        error = 0;
        return;
      }
      detail = result;
      _selectedKind = result.operation.kind;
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

  Future<void> reload() async {
    final id = selectedOperationId;
    if (id != null && !busy) await load(id, kind: _selectedKind);
  }

  Future<void> create(String revision, String? note) async {
    if (selectedOperationId != null) return;
    await _write('maintenance',
        () => _service.create(tenant, location, visit, revision, note));
  }

  Future<void> createFree(FreeOperationContent content) async {
    if (selectedOperationId != null) return;
    await _write(
        'free', () => _service.createFree(tenant, location, visit, content));
  }

  Future<void> saveFree(FreeOperationContent content) async {
    final current = detail?.operation;
    if (current == null || !current.isFree) return;
    await _write(
        'free',
        () => _service.updateFree(
            tenant, location, visit, current.id, current.version, content));
  }

  Future<void> saveNote(String? note) async {
    final current = detail;
    if (current == null || current.operation.isFree) return;
    await _write(
        'maintenance',
        () => _service.update(tenant, location, visit, current.operation.id,
            current.operation.version, note));
  }

  Future<void> voidSelected(MaintenanceOperation expected) async {
    final current = detail?.operation;
    if (current?.id != expected.id || current?.version != expected.version) {
      return;
    }
    await _write(expected.kind, () async {
      await _service.voidOperation(
          tenant, location, visit, expected.id, expected.version);
      return null;
    }, voiding: true);
  }

  Future<void> saveItem(
      MaintenanceItem item, String state, String? reason) async {
    final current = detail;
    if (current == null || current.operation.isFree) return;
    if (state == 'not_applicable' &&
        (reason == null || reason.trim().isEmpty)) {
      error = 400;
      _notify();
      return;
    }
    await _write(
        'maintenance',
        () => _service.updateItem(tenant, location, visit, current.operation.id,
            current.operation.version, item.id, item.version, state, reason));
  }

  bool _matchesSelection(MaintenanceDetail result, {String? kind}) {
    final operation = result.operation;
    final expectedKind = kind ?? _selectedKind;
    return operation.visitId == visit &&
        (selectedOperationId == null || operation.id == selectedOperationId) &&
        (expectedKind == null || operation.kind == expectedKind);
  }

  Future<void> _write(String kind, Future<MaintenanceDetail?> Function() action,
      {bool voiding = false}) async {
    if (busy || reloadRequired || _disposed) return;
    final reloadOnUnknown = kind == 'free' || voiding;
    final generation = ++_generation;
    busy = true;
    stale = false;
    error = null;
    _notify();
    var saved = false;
    try {
      final result = await action();
      if (_disposed || generation != _generation) return;
      if (result == null) {
        final id = selectedOperationId!;
        selectedOperationId = null;
        _selectedKind = null;
        detail = null;
        onVoided?.call(id);
      } else if (!_matchesSelection(result, kind: kind)) {
        detail = null;
        reloadRequired = true;
        error = 0;
        return;
      } else {
        selectedOperationId = result.operation.id;
        _selectedKind = result.operation.kind;
        detail = result;
      }
      saved = true;
    } on ApiFailure catch (e) {
      if (_disposed || generation != _generation) return;
      if (e.statusCode == 409 && detail != null) {
        stale = true;
        reloadRequired = true;
        try {
          final result = await _service.detail(
              tenant, location, visit, detail!.operation.id);
          if (_disposed || generation != _generation) return;
          if (!_matchesSelection(result, kind: kind)) {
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
        if (reloadOnUnknown && (e.statusCode == 0 || e.statusCode >= 500)) {
          reloadRequired = true;
        }
        if (e.statusCode == 401 || e.statusCode == 403) detail = null;
      }
    } on StaffNetworkException {
      if (_disposed || generation != _generation) return;
      error = 0;
      if (reloadOnUnknown) reloadRequired = true;
    } on StaffProtocolException {
      if (_disposed || generation != _generation) return;
      error = 0;
      if (reloadOnUnknown) reloadRequired = true;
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
    if (saved && !_disposed && generation == _generation) {
      onSaved?.call();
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

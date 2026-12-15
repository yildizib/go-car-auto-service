import 'package:flutter/foundation.dart';

import '../service/maintenance_operation_service.dart';

export '../service/maintenance_operation_service.dart'
    show OperationPart, OperationPartInput;

class OperationPartsController extends ChangeNotifier {
  OperationPartsController(
      this._service, this.tenant, this.location, this.visit, this.operation,
      {this.onSaved});

  final MaintenanceOperationService _service;
  final String tenant, location, visit, operation;
  final VoidCallback? onSaved;
  List<OperationPart> items = [];
  bool busy = false, _disposed = false, needsReload = false, denied = false;
  int offset = 0;
  int? error;

  bool get canNext => !busy && offset < 1000000 && items.length == 25;

  Future<void> load([int? page]) async {
    if (busy || _disposed || denied) return;
    await _run(() async {
      final start = page ?? offset;
      final result = await _service.parts(tenant, location, visit, operation,
          offset: start);
      if (_disposed) return;
      items = result;
      offset = start;
      needsReload = false;
    });
  }

  Future<void> save(OperationPartInput? input,
      {OperationPart? existing}) async {
    if (busy || _disposed || denied || needsReload) return;
    var saved = false;
    await _run(() async {
      await _service.changePart(tenant, location, visit, operation, input,
          existing: existing);
      saved = true;
      if (!_disposed) onSaved?.call();
    });
    if (_disposed || denied) return;
    if (saved || error == 409) {
      needsReload = true;
      await load(input == null || existing != null ? offset : 0);
    } else if (error == 0 || (error ?? 0) >= 500) {
      needsReload = true;
      notifyListeners();
    }
  }

  Future<void> _run(Future<void> Function() action) async {
    busy = true;
    error = null;
    notifyListeners();
    try {
      await action();
    } on ApiFailure catch (failure) {
      error = failure.statusCode;
      if (error == 401 || error == 403) {
        denied = true;
        items = [];
      }
    } on StaffNetworkException {
      error = 0;
    } on StaffProtocolException {
      error = 0;
    } on FormatException {
      error = 0;
    } on TypeError {
      error = 0;
    } finally {
      if (!_disposed) {
        busy = false;
        notifyListeners();
      }
    }
  }

  @override
  void dispose() {
    _disposed = true;
    super.dispose();
  }
}

import 'package:flutter/foundation.dart';
import '../service/staff_context_service.dart';

enum StaffContextView {
  loading,
  tenant,
  location,
  ready,
  empty,
  forbidden,
  unauthorized,
  network,
  error
}

class StaffContextController extends ChangeNotifier {
  StaffContextController(this._service);
  final StaffContextService _service;
  StaffContextView state = StaffContextView.loading;
  List<ContextOption> tenants = [], locations = [];
  ContextOption? tenant;
  ContextSelection? selection;
  int _generation = 0;
  bool _cameraActive = false;
  void reset() {
    _generation++;
    tenant = null;
    selection = null;
    tenants = [];
    locations = [];
    state = StaffContextView.loading;
    notifyListeners();
  }

  void _failure(ContextException e) {
    selection = null;
    state = switch (e.problem) {
      ContextProblem.unauthorized => StaffContextView.unauthorized,
      ContextProblem.forbidden => StaffContextView.forbidden,
      ContextProblem.network => StaffContextView.network,
      ContextProblem.error => StaffContextView.error
    };
  }

  Future<void> start() async {
    final generation = ++_generation;
    selection = null;
    tenant = null;
    state = StaffContextView.loading;
    notifyListeners();
    try {
      final found = await _service.tenants();
      if (generation != _generation) return;
      tenants = found;
      if (found.isEmpty) {
        state = StaffContextView.empty;
      } else if (found.length == 1) {
        await chooseTenant(found.first);
        return;
      } else {
        state = StaffContextView.tenant;
      }
    } on ContextException catch (e) {
      if (generation != _generation) return;
      _failure(e);
    }
    notifyListeners();
  }

  Future<void> chooseTenant(ContextOption value) async {
    final generation = ++_generation;
    tenant = value;
    selection = null;
    state = StaffContextView.loading;
    notifyListeners();
    try {
      final found = await _service.locations(value.id);
      if (generation != _generation) return;
      locations = found;
      if (found.isEmpty) {
        state = StaffContextView.empty;
      } else if (found.length == 1) {
        await chooseLocation(found.first);
        return;
      } else {
        state = StaffContextView.location;
      }
    } on ContextException catch (e) {
      if (generation != _generation) return;
      _failure(e);
    }
    notifyListeners();
  }

  Future<void> chooseLocation(ContextOption value) async {
    final chosen = tenant;
    if (chosen == null) return;
    final generation = ++_generation;
    selection = null;
    state = StaffContextView.loading;
    notifyListeners();
    try {
      final found = await _service.select(chosen.id, value.id);
      if (generation != _generation) return;
      selection = found;
      state = StaffContextView.ready;
    } on ContextException catch (e) {
      if (generation != _generation) return;
      _failure(e);
    }
    notifyListeners();
  }

  Future<T?> duringCamera<T>(Future<T?> Function() capture) async {
    final current = selection;
    if (current == null || _cameraActive) return null;
    final generation = _generation;
    _cameraActive = true;
    T? result;
    try {
      try {
        result = await capture();
      } finally {
        if (generation == _generation && identical(selection, current)) {
          try {
            final verified =
                await _service.select(current.tenant.id, current.location.id);
            if (verified.tenant.id != current.tenant.id ||
                verified.location.id != current.location.id) {
              throw const ContextException(ContextProblem.forbidden);
            }
          } on ContextException catch (error) {
            if (generation == _generation) {
              _failure(error);
              notifyListeners();
            }
          }
        }
      }
    } finally {
      _cameraActive = false;
    }
    return generation == _generation && identical(selection, current)
        ? result
        : null;
  }

  Future<void> revalidate() async {
    // The camera activity resumes Flutter before returning its result.
    // The same selection is checked before that result can reach the form.
    if (_cameraActive) return;
    final current = selection;
    if (current == null) return;
    final generation = ++_generation;
    selection = null;
    state = StaffContextView.loading;
    notifyListeners();
    try {
      final found =
          await _service.select(current.tenant.id, current.location.id);
      if (generation != _generation) return;
      selection = found;
      state = StaffContextView.ready;
    } on ContextException catch (e) {
      if (generation != _generation) return;
      _failure(e);
    }
    notifyListeners();
  }

  @override
  void dispose() {
    _generation++;
    super.dispose();
  }
}

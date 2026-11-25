import 'package:flutter/foundation.dart';
import '../service/staff_auth_service.dart';

enum StaffAuthView {
  signedOut,
  loading,
  changePassword,
  ready,
  invalid,
  expired,
  revoked,
  network,
  error
}

class StaffAuthController extends ChangeNotifier {
  StaffAuthController(this._service);
  final StaffAuthService _service;
  StaffAuthView state = StaffAuthView.signedOut;
  bool requiresChange = false;
  int _generation = 0;
  Future<void> _run(Future<bool?> Function() action) async {
    final generation = _generation;
    state = StaffAuthView.loading;
    notifyListeners();
    try {
      final needsChange = await action();
      if (generation != _generation) return;
      requiresChange = needsChange ?? false;
      state = needsChange == null
          ? StaffAuthView.signedOut
          : needsChange
              ? StaffAuthView.changePassword
              : StaffAuthView.ready;
    } on StaffAuthServiceException catch (e) {
      if (generation != _generation) return;
      state = switch (e.problem) {
        StaffAuthProblem.invalid => StaffAuthView.invalid,
        StaffAuthProblem.expired => StaffAuthView.expired,
        StaffAuthProblem.revoked => StaffAuthView.revoked,
        StaffAuthProblem.network => StaffAuthView.network,
        StaffAuthProblem.error => StaffAuthView.error
      };
    }
    notifyListeners();
  }

  Future<void> signIn(String login, String password) {
    requiresChange = false;
    return _run(() => _service.signIn(login, password));
  }

  Future<void> resume() => _run(_service.current);
  Future<void> changePassword(String password) =>
      _run(() => _service.changePassword(password));
  Future<void> signOut() async {
    _generation++;
    requiresChange = false;
    state = StaffAuthView.signedOut;
    notifyListeners();
    try {
      await _service.signOut();
    } on StaffAuthServiceException {
      // The UI remains signed out even if server revocation could not complete.
    }
  }
}

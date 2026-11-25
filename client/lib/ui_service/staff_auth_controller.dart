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
  Future<void> _run(Future<bool?> Function() action) async {
    state = StaffAuthView.loading;
    notifyListeners();
    try {
      final needsChange = await action();
      requiresChange = needsChange ?? false;
      state = needsChange == null
          ? StaffAuthView.signedOut
          : needsChange
              ? StaffAuthView.changePassword
              : StaffAuthView.ready;
    } on StaffAuthServiceException catch (e) {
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
    requiresChange = false;
    try {
      await _service.signOut();
      state = StaffAuthView.signedOut;
    } on StaffAuthServiceException catch (e) {
      state = e.problem == StaffAuthProblem.network
          ? StaffAuthView.network
          : StaffAuthView.signedOut;
    }
    notifyListeners();
  }
}

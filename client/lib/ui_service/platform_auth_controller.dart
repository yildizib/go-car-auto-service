import 'package:flutter/foundation.dart';

import '../service/platform_auth_service.dart';

enum PlatformAuthState {
  signedOut,
  loading,
  challenge,
  authenticated,
  failure,
  expiredOrRevoked,
}

class PlatformAuthController extends ChangeNotifier {
  PlatformAuthController(this._service, {this.onSessionChanged});
  final PlatformAuthService _service;
  final Future<void> Function()? onSessionChanged;
  PlatformAuthState state = PlatformAuthState.signedOut;
  Future<void> begin(String login, String password) async {
    state = PlatformAuthState.loading;
    notifyListeners();
    try {
      await _service.begin(login, password);
      state = PlatformAuthState.challenge;
    } catch (_) {
      state = PlatformAuthState.failure;
    }
    notifyListeners();
  }

  Future<void> verify(String code) async {
    state = PlatformAuthState.loading;
    notifyListeners();
    try {
      await _service.verify(code);
      state = PlatformAuthState.authenticated;
      await onSessionChanged?.call();
    } on PlatformChallengeRejected {
      state = PlatformAuthState.expiredOrRevoked;
    } catch (_) {
      state = PlatformAuthState.failure;
    }
    notifyListeners();
  }

  Future<void> signOut() async {
    try {
      await _service.signOut();
    } finally {
      state = PlatformAuthState.signedOut;
      await onSessionChanged?.call();
      notifyListeners();
    }
  }

  void retry() {
    state = PlatformAuthState.signedOut;
    notifyListeners();
  }
}

import '../core/platform_auth_contract.dart';
import '../facade/platform_auth_facade.dart';

class PlatformChallengeRejected implements Exception {
  const PlatformChallengeRejected();
}

class PlatformAuthService {
  const PlatformAuthService(this._facade);
  final PlatformAuthFacade _facade;
  Future<void> begin(String login, String password) =>
      _facade.begin(login, password);
  Future<void> verify(String code) async {
    try {
      await _facade.verify(code);
    } on PlatformAuthFailure catch (error) {
      if (error.statusCode == 401) throw const PlatformChallengeRejected();
      rethrow;
    }
  }

  Future<void> signOut() => _facade.signOut();
}

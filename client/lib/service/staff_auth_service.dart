import '../core/api_contract.dart';
import '../core/staff_auth.dart';
import '../facade/staff_auth_facade.dart';

enum StaffAuthProblem { invalid, expired, revoked, network, error }

class StaffAuthServiceException implements Exception {
  const StaffAuthServiceException(this.problem);
  final StaffAuthProblem problem;
}

class StaffAuthService {
  const StaffAuthService(this._facade);
  final StaffAuthFacade _facade;
  Future<T> _map<T>(Future<T> Function() run, {bool session = false}) async {
    try {
      return await run();
    } on StaffNetworkException {
      throw const StaffAuthServiceException(StaffAuthProblem.network);
    } on ApiFailure catch (e) {
      if (e.statusCode == 403 && e.message == 'Temporary password expired') {
        throw const StaffAuthServiceException(StaffAuthProblem.expired);
      }
      if (e.statusCode == 401) {
        throw StaffAuthServiceException(
            session ? StaffAuthProblem.revoked : StaffAuthProblem.invalid);
      }
      throw const StaffAuthServiceException(StaffAuthProblem.error);
    } catch (_) {
      throw const StaffAuthServiceException(StaffAuthProblem.error);
    }
  }

  Future<bool> signIn(String login, String password) async =>
      (await _map(() => _facade.signIn(login, password))).mustChangePassword;
  Future<bool?> current() async =>
      (await _map(_facade.current, session: true))?.mustChangePassword;
  Future<bool> refresh() async =>
      (await _map(_facade.refresh, session: true)).mustChangePassword;
  Future<bool> changePassword(String password) async =>
      (await _map(() => _facade.changePassword(password), session: true))
          .mustChangePassword;
  Future<void> signOut() => _map(_facade.signOut, session: true);
}

import '../core/api_contract.dart';
import '../core/staff_auth.dart';

class StaffAuthFacade {
  StaffAuthFacade(this._transport, this._store);
  final StaffAuthTransport _transport;
  final StaffCredentialStore _store;
  Future<StaffIdentity>? _inFlightRefresh;
  StaffIdentity _identity(Map<String, Object?> data) {
    final id = data['userId'], mustChange = data['mustChangePassword'];
    if (id is! String || mustChange is! bool) {
      throw const FormatException('Invalid session response');
    }
    return StaffIdentity(DecimalId(id).value, mustChange);
  }

  Future<StaffIdentity> _save(Map<String, Object?> data) async {
    final identity = _identity(data),
        access = data['accessToken'],
        refresh = data['refreshToken'];
    final token = RegExp(r'^[A-Za-z0-9_-]{43}$');
    if (access is! String ||
        refresh is! String ||
        !token.hasMatch(access) ||
        !token.hasMatch(refresh) ||
        access == refresh) {
      throw const FormatException('Invalid session response');
    }
    try {
      await _store.replace(StaffCredentials(access, refresh));
    } catch (_) {
      await _store.clear();
      rethrow;
    }
    return identity;
  }

  Future<StaffIdentity> signIn(String login, String password) async =>
      _save(await _transport.send('POST', '/api/v1/staff/sessions/sign-in',
          body: {'loginName': login, 'password': password}));
  Future<StaffIdentity?> current() async {
    final tokens = await _store.read();
    if (tokens == null) return null;
    try {
      return _identity(await _transport.send(
          'GET', '/api/v1/staff/sessions/current',
          bearer: tokens.accessToken));
    } on ApiFailure catch (error) {
      if (error.isUnauthorized) return refresh();
      rethrow;
    }
  }

  Future<StaffIdentity> refresh() {
    final pending = _inFlightRefresh;
    if (pending != null) return pending;
    final next = _refresh();
    _inFlightRefresh = next;
    return next.whenComplete(() {
      if (identical(_inFlightRefresh, next)) _inFlightRefresh = null;
    });
  }

  Future<StaffIdentity> _refresh() async {
    final tokens = await _store.read();
    if (tokens == null) throw const FormatException('No session');
    try {
      return await _save(await _transport.send(
          'POST', '/api/v1/staff/sessions/refresh',
          body: {'refreshToken': tokens.refreshToken}));
    } on ApiFailure catch (error) {
      if (error.isUnauthorized) await _store.clear();
      rethrow;
    }
  }

  Future<StaffIdentity> changePassword(String password) async {
    var tokens = await _store.read();
    if (tokens == null) throw const FormatException('No session');
    try {
      return await _save(await _transport.send(
          'POST', '/api/v1/staff/sessions/password',
          bearer: tokens.accessToken, body: {'newPassword': password}));
    } on ApiFailure catch (error) {
      if (!error.isUnauthorized) rethrow;
      await refresh();
      tokens = await _store.read();
      if (tokens == null) throw const FormatException('No session');
      return _save(await _transport.send(
          'POST', '/api/v1/staff/sessions/password',
          bearer: tokens.accessToken, body: {'newPassword': password}));
    }
  }

  Future<void> signOut() async {
    try {
      final pending = _inFlightRefresh;
      if (pending != null) {
        try {
          await pending;
        } catch (_) {}
      }
      var tokens = await _store.read();
      if (tokens == null) return;
      try {
        await _transport.send('POST', '/api/v1/staff/sessions/sign-out',
            bearer: tokens.accessToken);
      } on ApiFailure catch (error) {
        if (!error.isUnauthorized) rethrow;
        await refresh();
        tokens = await _store.read();
        if (tokens != null) {
          await _transport.send('POST', '/api/v1/staff/sessions/sign-out',
              bearer: tokens.accessToken);
        }
      }
    } finally {
      await _store.clear();
    }
  }
}

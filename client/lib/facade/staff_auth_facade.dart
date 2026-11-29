import 'dart:async';

import '../core/api_contract.dart';
import '../core/staff_auth.dart';

class StaffAuthFacade {
  StaffAuthFacade(this._transport, this._store);
  final StaffAuthTransport _transport;
  final StaffCredentialStore _store;
  Future<StaffIdentity>? _inFlightRefresh;
  Future<void> _mutationTail = Future.value();
  int _generation = 0;

  Future<T> _serialize<T>(Future<T> Function() action) {
    final result = _mutationTail.then((_) => action());
    _mutationTail =
        result.then<void>((_) {}, onError: (Object _, StackTrace __) {});
    return result;
  }

  void _checkGeneration(int generation) {
    if (generation != _generation) throw const FormatException('Session ended');
  }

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

  Future<StaffIdentity> signIn(String login, String password) =>
      _serialize(() async => _save(await _transport.send(
          'POST', '/api/v1/staff/sessions/sign-in',
          body: {'loginName': login, 'password': password})));
  Future<StaffIdentity?> current() async {
    final generation = _generation;
    final tokens = await _store.read();
    _checkGeneration(generation);
    if (tokens == null) return null;
    try {
      final identity = _identity(await _transport.send(
          'GET', '/api/v1/staff/sessions/current',
          bearer: tokens.accessToken));
      _checkGeneration(generation);
      return identity;
    } on ApiFailure catch (error) {
      _checkGeneration(generation);
      if (error.isUnauthorized) return refresh();
      rethrow;
    }
  }

  Future<T> authorized<T>(Future<T> Function(String accessToken) action) async {
    final generation = _generation;
    var credentials = await _store.read();
    _checkGeneration(generation);
    if (credentials == null) throw const FormatException('No session');
    try {
      final result = await action(credentials.accessToken);
      _checkGeneration(generation);
      return result;
    } on ApiFailure catch (error) {
      if (!error.isUnauthorized) rethrow;
      _checkGeneration(generation);
      final latest = await _store.read();
      _checkGeneration(generation);
      if (latest == null) throw const FormatException('No session');
      if (latest.accessToken == credentials.accessToken) await refresh();
      _checkGeneration(generation);
      credentials = await _store.read();
      if (credentials == null) throw const FormatException('No session');
      final result = await action(credentials.accessToken);
      _checkGeneration(generation);
      return result;
    }
  }

  /// Sends a mutation at most once; even an authentication failure is not replayed.
  Future<T> authorizedOnce<T>(
    Future<T> Function(String accessToken) action,
  ) async {
    final generation = _generation;
    final credentials = await _store.read();
    _checkGeneration(generation);
    if (credentials == null) throw const FormatException('No session');
    final result = await action(credentials.accessToken);
    _checkGeneration(generation);
    return result;
  }

  Future<StaffIdentity> refresh() {
    final pending = _inFlightRefresh;
    if (pending != null) return pending;
    final generation = _generation;
    final next = _serialize(() {
      _checkGeneration(generation);
      return _refresh();
    });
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

  Future<StaffIdentity> changePassword(String password) =>
      _serialize(() => _changePassword(password));

  Future<StaffIdentity> _changePassword(String password) async {
    var tokens = await _store.read();
    if (tokens == null) throw const FormatException('No session');
    try {
      return await _save(await _transport.send(
          'POST', '/api/v1/staff/sessions/password',
          bearer: tokens.accessToken, body: {'newPassword': password}));
    } on ApiFailure catch (error) {
      if (!error.isUnauthorized) rethrow;
      await _refresh();
      tokens = await _store.read();
      if (tokens == null) throw const FormatException('No session');
      return _save(await _transport.send(
          'POST', '/api/v1/staff/sessions/password',
          bearer: tokens.accessToken, body: {'newPassword': password}));
    }
  }

  Future<void> signOut() {
    _generation++;
    return _serialize(_signOut);
  }

  Future<void> _signOut() async {
    try {
      var tokens = await _store.read();
      if (tokens == null) return;
      try {
        await _transport.send('POST', '/api/v1/staff/sessions/sign-out',
            bearer: tokens.accessToken);
      } on ApiFailure catch (error) {
        if (!error.isUnauthorized) rethrow;
        await _refresh();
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

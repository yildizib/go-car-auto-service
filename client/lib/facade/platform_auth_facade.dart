import '../core/platform_auth_contract.dart';
import '../core/platform_context.dart';
import 'platform_session_facade.dart';

/// Platform credentials are stored only in a separate operating-system keychain item.
class PlatformAuthFacade implements PlatformSessionFacade {
  PlatformAuthFacade(this._transport, this._store);
  final PlatformAuthTransport _transport;
  final PlatformCredentialStore _store;
  String? _challenge;
  PlatformCredentials? _credentials;
  Future<void>? _inFlightRefresh;
  Future<void>? _inFlightVerify;
  Future<void>? _inFlightSignOut;
  bool _signingOut = false;
  int _generation = 0;
  Future<void> begin(String login, String password) async {
    if (_signingOut) throw const PlatformAuthFailure(401);
    final generation = _generation;
    _challenge = null;
    final data = await _transport.request(
      'POST',
      '/api/v1/platform/auth/challenge',
      body: {'login': login, 'password': password},
    );
    final value = data['challenge'];
    if (value is! String || !RegExp(r'^[A-Za-z0-9_-]{43}$').hasMatch(value)) {
      throw const FormatException('Invalid challenge');
    }
    if (_signingOut || generation != _generation) {
      throw const PlatformAuthFailure(401);
    }
    _challenge = value;
  }

  PlatformCredentials _parse(Map<String, Object?> data) {
    final access = data['accessToken'], refresh = data['refreshToken'];
    final pattern = RegExp(r'^[A-Za-z0-9_-]{43}$');
    if (access is! String ||
        refresh is! String ||
        !pattern.hasMatch(access) ||
        !pattern.hasMatch(refresh) ||
        access == refresh) {
      throw const FormatException('Invalid platform session');
    }
    return PlatformCredentials(access, refresh);
  }

  Future<void> _save(PlatformCredentials credentials) async {
    try {
      await _store.replace(credentials);
      _credentials = credentials;
    } catch (_) {
      _credentials = null;
      try {
        await _store.clear();
      } catch (_) {}
      try {
        await _transport.request(
          'POST',
          '/api/v1/platform/auth/sign-out',
          bearer: credentials.accessToken,
        );
      } catch (_) {}
      rethrow;
    }
  }

  Future<void> verify(String code) {
    if (_signingOut) return Future.error(const PlatformAuthFailure(401));
    final pending = _inFlightVerify;
    if (pending != null) return pending;
    final next = _verify(code);
    _inFlightVerify = next;
    return next.whenComplete(() {
      if (identical(_inFlightVerify, next)) _inFlightVerify = null;
    });
  }

  Future<void> _verify(String code) async {
    final challenge = _challenge;
    if (challenge == null) throw const PlatformAuthFailure(401);
    final data = await _transport.request(
      'POST',
      '/api/v1/platform/auth/verify',
      body: {'challenge': challenge, 'code': code},
    );
    await _save(_parse(data));
    _challenge = null;
  }

  Future<void> refresh() {
    if (_signingOut) return Future.error(const PlatformAuthFailure(401));
    final pending = _inFlightRefresh;
    if (pending != null) return pending;
    final next = _refresh();
    _inFlightRefresh = next;
    return next.whenComplete(() {
      if (identical(_inFlightRefresh, next)) _inFlightRefresh = null;
    });
  }

  /// A mutation is never replayed after an ambiguous response.
  Future<Map<String, Object?>> authenticatedRequest(
    String method,
    String path, {
    Map<String, Object?>? body,
  }) async {
    if (_signingOut) throw const PlatformAuthFailure(401);
    final generation = _generation;
    // Revalidate and refresh before sending a mutation, never replay one after
    // sending it: a lost response does not prove that the transaction failed.
    if (await activePlatformContext() == null) {
      throw const PlatformAuthFailure(401);
    }
    final credentials = _credentials;
    if (credentials == null || _signingOut || generation != _generation) {
      throw const PlatformAuthFailure(401);
    }
    final result = await _transport.request(
      method,
      path,
      bearer: credentials.accessToken,
      body: body,
    );
    if (_signingOut || generation != _generation) {
      throw const PlatformAuthFailure(401);
    }
    return result;
  }

  Future<void> _refresh() async {
    final current = _credentials ?? await _store.read();
    if (current == null) throw const PlatformAuthFailure(401);
    try {
      final data = await _transport.request(
        'POST',
        '/api/v1/platform/auth/refresh',
        body: {'refreshToken': current.refreshToken},
      );
      await _save(_parse(data));
    } on PlatformAuthFailure catch (error) {
      if (error.statusCode == 401) {
        _credentials = null;
        await _store.clear();
      }
      rethrow;
    }
  }

  @override
  Future<PlatformContext?> activePlatformContext() async {
    if (_signingOut) return null;
    final generation = _generation;
    if (_credentials == null) {
      final loaded = await _store.read();
      if (_signingOut || generation != _generation) return null;
      _credentials = loaded;
    }
    if (_signingOut || generation != _generation) return null;
    var credentials = _credentials;
    if (credentials == null) return null;
    Map<String, Object?> data;
    try {
      data = await _transport.request(
        'GET',
        '/api/v1/platform/auth/me',
        bearer: credentials.accessToken,
      );
    } on PlatformAuthFailure catch (error) {
      if (error.statusCode != 401) rethrow;
      if (_signingOut || generation != _generation) return null;
      try {
        await refresh();
      } on PlatformAuthFailure catch (refreshError) {
        if (refreshError.statusCode == 401) return null;
        rethrow;
      }
      if (_signingOut || generation != _generation) return null;
      credentials = _credentials;
      if (credentials == null) return null;
      data = await _transport.request(
        'GET',
        '/api/v1/platform/auth/me',
        bearer: credentials.accessToken,
      );
    }
    if (_signingOut || generation != _generation) return null;
    final login = data['loginName'];
    if (login is! String || login.isEmpty) {
      throw const FormatException('Invalid platform identity');
    }
    return PlatformContext(identity: login);
  }

  Future<void> signOut() {
    final current = _inFlightSignOut;
    if (current != null) return current;
    _signingOut = true;
    _generation++;
    final next = _signOut();
    _inFlightSignOut = next;
    return next.whenComplete(() {
      if (identical(_inFlightSignOut, next)) _inFlightSignOut = null;
      _signingOut = false;
    });
  }

  Future<void> _signOut() async {
    for (final pending in [_inFlightVerify, _inFlightRefresh]) {
      if (pending != null) {
        try {
          await pending;
        } catch (_) {}
      }
    }
    var credentials = _credentials ?? await _store.read();
    try {
      if (credentials != null) {
        try {
          await _transport.request(
            'POST',
            '/api/v1/platform/auth/sign-out',
            bearer: credentials.accessToken,
          );
        } on PlatformAuthFailure catch (error) {
          if (error.statusCode != 401) rethrow;
          await _refresh();
          credentials = _credentials;
          if (credentials != null) {
            await _transport.request(
              'POST',
              '/api/v1/platform/auth/sign-out',
              bearer: credentials.accessToken,
            );
          }
        }
      }
    } finally {
      _credentials = null;
      _challenge = null;
      await _store.clear();
    }
  }
}

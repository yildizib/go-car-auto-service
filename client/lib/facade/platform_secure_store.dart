import 'dart:convert';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import '../core/platform_auth_contract.dart';

abstract interface class PlatformSecureBackend {
  Future<String?> read(String key);
  Future<void> write(String key, String value);
  Future<void> delete(String key);
}

class OsPlatformSecureBackend implements PlatformSecureBackend {
  const OsPlatformSecureBackend(this._storage);
  const OsPlatformSecureBackend.production()
      : _storage = const FlutterSecureStorage(
            mOptions: MacOsOptions(usesDataProtectionKeychain: false));
  final FlutterSecureStorage _storage;
  @override
  Future<String?> read(String key) => _storage.read(key: key);
  @override
  Future<void> write(String key, String value) =>
      _storage.write(key: key, value: value);
  @override
  Future<void> delete(String key) => _storage.delete(key: key);
}

class SecurePlatformCredentialStore implements PlatformCredentialStore {
  const SecurePlatformCredentialStore(this._backend);
  final PlatformSecureBackend _backend;
  static const _key = 'platform.session.v1';
  @override
  Future<PlatformCredentials?> read() async {
    final value = await _backend.read(_key);
    if (value == null) return null;
    try {
      final object = jsonDecode(value);
      if (object is! Map ||
          object['access'] is! String ||
          object['refresh'] is! String) {
        throw const FormatException('Invalid stored platform credentials');
      }
      final access = object['access'] as String,
          refresh = object['refresh'] as String;
      final pattern = RegExp(r'^[A-Za-z0-9_-]{43}$');
      if (!pattern.hasMatch(access) ||
          !pattern.hasMatch(refresh) ||
          access == refresh) {
        throw const FormatException('Invalid stored platform credentials');
      }
      return PlatformCredentials(access, refresh);
    } on FormatException {
      await _backend.delete(_key);
      rethrow;
    }
  }

  @override
  Future<void> replace(PlatformCredentials credentials) => _backend.write(
      _key,
      jsonEncode({
        'access': credentials.accessToken,
        'refresh': credentials.refreshToken
      }));
  @override
  Future<void> clear() => _backend.delete(_key);
}

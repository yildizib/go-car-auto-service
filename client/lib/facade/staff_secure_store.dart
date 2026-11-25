import 'dart:convert';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import '../core/staff_auth.dart';

abstract interface class StaffSecureBackend {
  Future<String?> read(String key);
  Future<void> write(String key, String value);
  Future<void> delete(String key);
}

class OsStaffSecureBackend implements StaffSecureBackend {
  const OsStaffSecureBackend(this._storage);
  const OsStaffSecureBackend.production()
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

/// Both credentials share a single protected item so they are never stored in
/// separate writes. Implementations must not use shared preferences or log data.
class SecureStaffCredentialStore implements StaffCredentialStore {
  const SecureStaffCredentialStore(this._backend);
  final StaffSecureBackend _backend;
  static const _key = 'staff.session.v1';
  @override
  Future<StaffCredentials?> read() async {
    final value = await _backend.read(_key);
    if (value == null) return null;
    try {
      final object = jsonDecode(value);
      if (object is! Map ||
          object['access'] is! String ||
          object['refresh'] is! String) {
        throw const FormatException('Invalid stored credentials');
      }
      final access = object['access'] as String,
          refresh = object['refresh'] as String;
      final pattern = RegExp(r'^[A-Za-z0-9_-]{43}$');
      if (!pattern.hasMatch(access) ||
          !pattern.hasMatch(refresh) ||
          access == refresh) {
        throw const FormatException('Invalid stored credentials');
      }
      return StaffCredentials(access, refresh);
    } on FormatException {
      await _backend.delete(_key);
      rethrow;
    }
  }

  @override
  Future<void> replace(StaffCredentials credentials) => _backend.write(
      _key,
      jsonEncode({
        'access': credentials.accessToken,
        'refresh': credentials.refreshToken
      }));
  @override
  Future<void> clear() => _backend.delete(_key);
}

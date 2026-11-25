/// A platform-only HTTP transport; callers must not use the tenant session.
abstract interface class PlatformAuthTransport {
  Future<Map<String, Object?>> request(
    String method,
    String path, {
    Map<String, Object?>? body,
    String? bearer,
  });
}

class PlatformAuthFailure implements Exception {
  const PlatformAuthFailure(this.statusCode);
  final int statusCode;
}

class PlatformCredentials {
  const PlatformCredentials(this.accessToken, this.refreshToken);
  final String accessToken;
  final String refreshToken;
}

abstract interface class PlatformCredentialStore {
  Future<PlatformCredentials?> read();
  Future<void> replace(PlatformCredentials credentials);
  Future<void> clear();
}

class PlatformAuthNetworkFailure implements Exception {
  const PlatformAuthNetworkFailure();
}

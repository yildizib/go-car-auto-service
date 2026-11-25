/// Persistence must use an operating-system protected credential store.
/// Implementations must replace both tokens atomically and must not log them.
abstract interface class StaffCredentialStore {
  Future<StaffCredentials?> read();
  Future<void> replace(StaffCredentials credentials);
  Future<void> clear();
}

class StaffCredentials {
  const StaffCredentials(this.accessToken, this.refreshToken);
  final String accessToken;
  final String refreshToken;
}

/// Adapter sends JSON over HTTPS and throws ApiFailure or StaffNetworkException.
abstract interface class StaffAuthTransport {
  Future<Map<String, Object?>> send(String method, String path,
      {Map<String, Object?>? body, String? bearer});
}

class StaffProtocolException implements Exception {
  const StaffProtocolException();
}

class StaffNetworkException implements Exception {
  const StaffNetworkException();
}

class StaffIdentity {
  const StaffIdentity(this.userId, this.mustChangePassword);
  final String userId;
  final bool mustChangePassword;
}

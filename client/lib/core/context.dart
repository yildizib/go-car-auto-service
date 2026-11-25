/// An authenticated context supplied by the identity integration.
class ActiveContext {
  const ActiveContext({required this.tenant, required this.location});
  final String tenant;
  final String location;
}

/// The transport boundary will be implemented by the API integration issue.
abstract interface class ApiClient {
  Future<Object?> request(String method, String path);
}

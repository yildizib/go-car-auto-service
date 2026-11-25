import '../core/context.dart';

/// Transport access stays behind the facade boundary.
class HealthFacade {
  const HealthFacade(this._api);
  final ApiClient _api;
  Future<bool> isReady() async {
    final response = await _api.request('GET', '/api/v1/health/ready');
    if (response is! Map || response['status'] != 'ok') {
      throw const FormatException('Invalid health response');
    }
    return true;
  }
}

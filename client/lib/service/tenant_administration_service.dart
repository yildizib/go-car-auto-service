import '../core/api_contract.dart';
import '../facade/tenant_administration_facade.dart';

class TenantAdministrationException implements Exception {
  const TenantAdministrationException(this.statusCode);
  final int statusCode;
}

class TenantAdministrationService {
  const TenantAdministrationService(this._facade);
  final TenantAdministrationFacade _facade;

  Future<Map<String, Object?>> request(
    String method,
    String path,
    String tenant,
    String location, [
    Map<String, Object?>? body,
  ]) async {
    try {
      return await _facade.send(
        method,
        '/api/v1/staff/administration$path',
        tenant,
        location,
        body,
      );
    } on ApiFailure catch (error) {
      throw TenantAdministrationException(error.statusCode);
    }
  }
}

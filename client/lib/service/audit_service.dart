import '../core/api_contract.dart';
import '../facade/audit_facade.dart';

class AuditException implements Exception {
  const AuditException(this.statusCode);
  final int statusCode;
}

class AuditService {
  AuditService(this._facade);
  final AuditFacade _facade;
  Future<Map<String, Object?>> get(
    String path,
    String tenant,
    String location,
  ) async {
    try {
      return await _facade.get('/api/v1/audit$path', tenant, location);
    } on ApiFailure catch (error) {
      throw AuditException(error.statusCode);
    }
  }
}

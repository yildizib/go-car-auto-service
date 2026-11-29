import 'staff_auth_facade.dart';
import 'staff_auth_transport.dart';

class AuditFacade {
  AuditFacade(this._auth, this._transport);
  final StaffAuthFacade _auth;
  final StaffHttpTransport _transport;

  Future<Map<String, Object?>> get(
    String path,
    String tenant,
    String location,
  ) =>
      _auth.authorized(
        (token) => _transport.sendAudit(
          path,
          bearer: token,
          tenantId: tenant,
          locationId: location,
        ),
      );
}

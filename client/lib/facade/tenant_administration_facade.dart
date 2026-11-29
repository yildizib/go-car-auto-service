import 'staff_auth_facade.dart';
import 'staff_auth_transport.dart';

class TenantAdministrationFacade {
  const TenantAdministrationFacade(this._auth, this._transport);
  final StaffAuthFacade _auth;
  final StaffHttpTransport _transport;

  Future<Map<String, Object?>> send(
    String method,
    String path,
    String tenant,
    String location,
    Map<String, Object?>? body,
  ) =>
      _auth.authorized(
        (token) => _transport.sendAdministration(
          method,
          path,
          bearer: token,
          tenantId: tenant,
          locationId: location,
          body: body,
        ),
      );
}

import '../core/tenant_trash.dart';
import 'staff_auth_facade.dart';
import 'staff_auth_transport.dart';

class TenantTrashFacade {
  TenantTrashFacade(this._auth, this._transport);
  final StaffAuthFacade _auth;
  final StaffHttpTransport _transport;

  Future<Map<String, Object?>> request(
    TrashKind kind,
    String tenant,
    String location, {
    String? id,
    String? version,
    int offset = 0,
  }) {
    Future<Map<String, Object?>> send(String token) => _transport.sendTrash(
          kind,
          bearer: token,
          tenantId: tenant,
          locationId: location,
          id: id,
          version: version,
          offset: offset,
        );
    return version == null
        ? _auth.authorized(send)
        : _auth.authorizedOnce(send);
  }
}

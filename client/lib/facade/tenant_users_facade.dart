import '../core/tenant_user.dart';
import 'staff_auth_facade.dart';
import 'staff_auth_transport.dart';

class TenantUsersFacade {
  const TenantUsersFacade(this._auth, this._transport);
  final StaffAuthFacade _auth;
  final StaffHttpTransport _transport;

  TenantUser _parse(Object? data) {
    if (data is! Map ||
        data['id'] is! String ||
        data['displayName'] is! String ||
        data['status'] is! String ||
        data['version'] is! String ||
        !['active', 'inactive'].contains(data['status'])) {
      throw const FormatException('Invalid membership');
    }
    final id = RegExp(r'^[1-9][0-9]*$');
    if (!id.hasMatch(data['id'] as String) ||
        !id.hasMatch(data['version'] as String)) {
      throw const FormatException('Invalid membership identifier');
    }
    return TenantUser(
      data['id'] as String,
      data['displayName'] as String,
      data['status'] as String,
      data['version'] as String,
    );
  }

  Future<List<TenantUser>> list(
      String tenant, String location, int offset) async {
    final result = await _auth.authorized(
      (token) => _transport.sendTenantUsers(
        'GET',
        '/api/v1/staff/users?limit=25&offset=$offset',
        bearer: token,
        tenantId: tenant,
        locationId: location,
      ),
    );
    if (result['items'] is! List) throw const FormatException('Invalid list');
    return (result['items'] as List).map(_parse).toList(growable: false);
  }

  Future<Map<String, Object?>> _request(
          String tenant, String location, String method, String path,
          {Map<String, Object?>? body}) =>
      _auth.authorized((token) => _transport.sendTenantUsers(method, path,
          bearer: token, tenantId: tenant, locationId: location, body: body));

  Future<TenantUserDetail> detail(
      String tenant, String location, String id) async {
    final data =
        await _request(tenant, location, 'GET', '/api/v1/staff/users/$id');
    List<String> ids(Object? value) {
      if (value is! List ||
          value.any(
              (x) => x is! String || !RegExp(r'^[1-9][0-9]*$').hasMatch(x))) {
        throw const FormatException('Invalid assignments');
      }
      return value.cast<String>();
    }

    return TenantUserDetail(
        _parse(data), ids(data['roleIds']), ids(data['locationIds']));
  }

  Future<Map<String, List<Map<String, String>>>> options(
      String tenant, String location) async {
    final data =
        await _request(tenant, location, 'GET', '/api/v1/staff/users/options');
    List<Map<String, String>> parse(Object? value) {
      if (value is! List) throw const FormatException('Invalid options');
      return value.map((item) {
        if (item is! Map ||
            item['id'] is! String ||
            item['name'] is! String ||
            !RegExp(r'^[1-9][0-9]*$').hasMatch(item['id'] as String)) {
          throw const FormatException('Invalid option');
        }
        return {'id': item['id'] as String, 'name': item['name'] as String};
      }).toList(growable: false);
    }

    return {
      'roles': parse(data['roles']),
      'locations': parse(data['locations'])
    };
  }

  Future<String> create(
      String tenant, String location, String login, String name) async {
    final data = await _request(tenant, location, 'POST', '/api/v1/staff/users',
        body: {'login': login, 'displayName': name});
    if (data['temporaryPassword'] is! String) {
      throw const FormatException('Invalid credential');
    }
    return data['temporaryPassword'] as String;
  }

  Future<String> reset(String tenant, String location, TenantUser user) async {
    final data = await _request(
        tenant, location, 'POST', '/api/v1/staff/users/${user.id}/credentials',
        body: {'version': user.version});
    if (data['temporaryPassword'] is! String) {
      throw const FormatException('Invalid credential');
    }
    return data['temporaryPassword'] as String;
  }

  Future<void> assign(String tenant, String location, TenantUser user,
      String kind, String target, bool granted) async {
    await _request(tenant, location, 'PUT',
        '/api/v1/staff/users/${user.id}/assignments/$kind/$target',
        body: {'version': user.version, 'granted': granted});
  }

  Future<TenantUser> update(
    String tenant,
    String location,
    TenantUser user,
    String name,
    String status,
  ) async {
    final result = await _auth.authorized(
      (token) => _transport.sendTenantUsers(
        'PATCH',
        '/api/v1/staff/users/${user.id}',
        bearer: token,
        tenantId: tenant,
        locationId: location,
        body: {'version': user.version, 'displayName': name, 'status': status},
      ),
    );
    return _parse(result);
  }
}

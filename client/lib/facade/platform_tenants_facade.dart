import '../core/platform_tenants.dart';
import 'platform_auth_facade.dart';

class PlatformTenantsFacade {
  const PlatformTenantsFacade(this._auth);
  final PlatformAuthFacade _auth;
  Future<List<PlatformTenant>> list(int offset) async {
    if (offset < 0 || offset > 1000000 || offset % 25 != 0) {
      throw ArgumentError.value(offset, 'offset');
    }
    final data = await _auth.authenticatedRequest(
      'GET',
      '/api/v1/platform/tenants?limit=25&offset=$offset',
    );
    final items = data['items'];
    if (items is! List) throw const FormatException('Invalid tenant list');
    return items.map(PlatformTenant.parse).toList();
  }

  Future<PlatformTenant> detail(String id) async => PlatformTenant.parse(
        await _auth.authenticatedRequest('GET', '/api/v1/platform/tenants/$id'),
      );
  Future<ProvisionedTenant> create(Map<String, Object?> input) async {
    final data = await _auth.authenticatedRequest(
      'POST',
      '/api/v1/platform/tenants',
      body: input,
    );
    final password = data['temporaryPassword'];
    if (password is! String || password.isEmpty) {
      throw const FormatException('Invalid credential');
    }
    return ProvisionedTenant(PlatformTenant.parse(data['tenant']), password);
  }
}

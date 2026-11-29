import '../core/platform_tenants.dart';
import '../core/platform_auth_contract.dart';
import '../facade/platform_tenants_facade.dart';

export '../core/platform_tenants.dart';

class PlatformTenantFailure implements Exception {
  const PlatformTenantFailure(this.statusCode);
  final int statusCode;
}

class PlatformTenantsService {
  const PlatformTenantsService(this._facade);
  final PlatformTenantsFacade _facade;
  Future<T> _run<T>(Future<T> Function() work) async {
    try {
      return await work();
    } on PlatformAuthFailure catch (error) {
      throw PlatformTenantFailure(error.statusCode);
    }
  }

  Future<List<PlatformTenant>> list(int offset) =>
      _run(() => _facade.list(offset));
  Future<PlatformTenant> detail(String id) => _run(() => _facade.detail(id));
  Future<ProvisionedTenant> create(Map<String, Object?> input) =>
      _run(() => _facade.create(input));
}

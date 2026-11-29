import '../core/platform_auth_contract.dart';
import '../core/platform_support.dart';
import '../core/platform_tenants.dart';
import '../facade/platform_support_facade.dart';
export '../core/platform_support.dart';
export '../core/platform_tenants.dart';

class SupportFailure implements Exception {
  const SupportFailure(this.statusCode);
  final int statusCode;
}

class PlatformSupportService {
  const PlatformSupportService(this._facade);
  final PlatformSupportFacade _facade;
  Future<T> _run<T>(Future<T> Function() work) async {
    try {
      return await work();
    } on PlatformAuthFailure catch (e) {
      throw SupportFailure(e.statusCode);
    }
  }

  Future<List<PlatformTenant>> tenants(int offset) =>
      _run(() => _facade.tenants(offset));
  Future<List<SupportSession>> list(int offset, String? tenant) =>
      _run(() => _facade.list(offset, tenant));
  Future<SupportSession> open(String tenant, String reason, int duration) =>
      _run(() => _facade.open(tenant, reason, duration));
  Future<SupportSession> end(String id) => _run(() => _facade.end(id));
  Future<PlatformTenant> summary(String id) => _run(() => _facade.summary(id));
}

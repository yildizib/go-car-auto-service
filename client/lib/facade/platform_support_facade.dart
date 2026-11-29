import '../core/platform_support.dart';
import '../core/platform_tenants.dart';
import 'platform_auth_facade.dart';
import 'platform_tenants_facade.dart';

class PlatformSupportFacade {
  const PlatformSupportFacade(this._auth, this._tenants);
  final PlatformAuthFacade _auth;
  final PlatformTenantsFacade _tenants;
  Future<List<PlatformTenant>> tenants(int offset) => _tenants.list(offset);
  Future<List<SupportSession>> list(int offset, String? tenantId) async {
    if (offset < 0 ||
        offset > 1000000 ||
        offset % 25 != 0 ||
        (tenantId != null && !_id.hasMatch(tenantId))) {
      throw ArgumentError('Invalid support filter');
    }
    final filter = tenantId == null ? '' : '&tenantId=$tenantId';
    final data = await _auth.authenticatedRequest('GET',
        '/api/v1/platform/support-sessions?limit=25&offset=$offset$filter');
    final items = data['items'];
    if (items is! List) throw const FormatException('Invalid support list');
    return items.map(SupportSession.parse).toList();
  }

  Future<SupportSession> open(
      String tenantId, String reason, int duration) async {
    if (!_id.hasMatch(tenantId) ||
        reason.trim().isEmpty ||
        reason != reason.trim() ||
        duration < 1 ||
        duration > 60) {
      throw ArgumentError('Invalid support request');
    }
    return SupportSession.parse(await _auth.authenticatedRequest(
        'POST', '/api/v1/platform/support-sessions',
        body: {
          'tenantId': tenantId,
          'reason': reason,
          'durationMinutes': duration,
        }));
  }

  Future<SupportSession> end(String id) async {
    if (!_id.hasMatch(id)) throw ArgumentError('Invalid support identifier');
    return SupportSession.parse(await _auth.authenticatedRequest(
        'POST', '/api/v1/platform/support-sessions/$id/end'));
  }

  Future<PlatformTenant> summary(String id) async {
    if (!_id.hasMatch(id)) throw ArgumentError('Invalid support identifier');
    return PlatformTenant.parse(await _auth.authenticatedRequest(
        'GET', '/api/v1/platform/support-sessions/$id/summary'));
  }
}

final _id = RegExp(r'^[1-9][0-9]{0,18}$');

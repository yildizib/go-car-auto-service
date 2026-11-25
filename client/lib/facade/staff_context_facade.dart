import '../core/staff_auth.dart';
import '../core/staff_context.dart';
import 'staff_auth_facade.dart';

class StaffContextFacade {
  const StaffContextFacade(this._auth, this._transport);
  final StaffAuthFacade _auth;
  final StaffAuthTransport _transport;
  StaffContextChoice _choice(Object? value) {
    if (value is! Map ||
        value['id'] is! String ||
        value['name'] is! String ||
        (value['name'] as String).isEmpty) {
      throw const FormatException('Invalid context choice');
    }
    return StaffContextChoice(value['id'] as String, value['name'] as String);
  }

  Future<List<StaffContextChoice>> tenants() async {
    final data = await _auth.authorized((token) =>
        _transport.send('GET', '/api/v1/staff/context/tenants', bearer: token));
    if (data['items'] is! List) {
      throw const FormatException('Invalid tenant list');
    }
    return (data['items'] as List).map(_choice).toList(growable: false);
  }

  Future<List<StaffContextChoice>> locations(String tenantId) async {
    final data = await _auth.authorized((token) => _transport.send(
        'GET', '/api/v1/staff/context/tenants/$tenantId/locations',
        bearer: token));
    if (data['items'] is! List) {
      throw const FormatException('Invalid location list');
    }
    return (data['items'] as List).map(_choice).toList(growable: false);
  }

  Future<StaffSelection> select(String tenantId, String locationId) async {
    final data = await _auth.authorized((token) => _transport.send(
        'POST', '/api/v1/staff/context/selection',
        bearer: token, body: {'tenantId': tenantId, 'locationId': locationId}));
    final selection =
        StaffSelection(_choice(data['tenant']), _choice(data['location']));
    if (selection.tenant.id != tenantId ||
        selection.location.id != locationId) {
      throw const FormatException('Mismatched selection');
    }
    return selection;
  }
}

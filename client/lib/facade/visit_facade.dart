import '../core/api_contract.dart';
import '../core/amendment_preview.dart';
import '../core/visit.dart';
import 'staff_auth_facade.dart';
import 'staff_auth_transport.dart';

class VisitFacade {
  VisitFacade(this._auth, this._transport);
  final StaffAuthFacade _auth;
  final StaffHttpTransport _transport;

  Future<List<Visit>> list(String tenant, String location,
      {String? locationId,
      String? status,
      String? from,
      String? to,
      int offset = 0}) async {
    final uri = Uri(path: '/api/v1/visits', queryParameters: {
      'limit': '25',
      'offset': '$offset',
      if (locationId != null) 'locationId': DecimalId(locationId).value,
      if (status != null) 'status': status,
      if (from != null) 'from': from,
      if (to != null) 'to': to,
    });
    final data = await _auth.authorized((token) => _transport.sendVisit(
        'GET', uri.toString(),
        bearer: token, tenantId: tenant, locationId: location));
    return (data['items'] as List)
        .map((v) => Visit.fromJson(Map<String, Object?>.from(v as Map)))
        .toList(growable: false);
  }

  Future<Visit> detail(String tenant, String location, String id) async {
    final value = DecimalId(id).value;
    return Visit.detailFromJson(await _auth.authorized((token) =>
        _transport.sendVisit('GET', '/api/v1/visits/$value',
            bearer: token, tenantId: tenant, locationId: location)));
  }

  Future<Visit> update(String tenant, String location, String id,
      Map<String, Object?> body) async {
    final value = DecimalId(id).value;
    return _auth.authorizedOnce((token) async => Visit.detailFromJson(
        await _transport.sendVisit('PATCH', '/api/v1/visits/$value',
            bearer: token,
            tenantId: tenant,
            locationId: location,
            body: body)));
  }

  Future<Visit> finalize(String tenant, String location, String id,
      VisitLifecycle action, Map<String, Object?> body) async {
    final value = DecimalId(id).value;
    return _auth.authorizedOnce(
        (token) async => Visit.detailFromJson(await _transport.sendVisit(
              'POST',
              '/api/v1/visits/$value/${action.name}',
              bearer: token,
              tenantId: tenant,
              locationId: location,
              body: body,
            )));
  }

  Future<({Visit source, Visit destination})> transfer(String tenant,
      String location, String id, Map<String, Object?> body) async {
    final value = DecimalId(id).value;
    return _auth.authorizedOnce((token) async {
      final data = await _transport.sendVisit(
        'POST',
        '/api/v1/visits/$value/transfer',
        bearer: token,
        tenantId: tenant,
        locationId: location,
        body: body,
      );
      return (
        source: Visit.detailFromJson(
            Map<String, Object?>.from(data['source'] as Map)),
        destination: Visit.detailFromJson(
            Map<String, Object?>.from(data['destination'] as Map)),
      );
    });
  }

  Future<AmendmentPreview> previewAmendment(String tenant, String location,
      String id, Map<String, Object?> body) async {
    final value = DecimalId(id).value;
    final data = await _auth.authorized((token) => _transport.sendVisit(
        'POST', '/api/v1/visits/$value/amend/preview',
        bearer: token, tenantId: tenant, locationId: location, body: body));
    return AmendmentPreview.visit(data);
  }

  Future<Visit> amend(String tenant, String location, String id,
      Map<String, Object?> body) async {
    final value = DecimalId(id).value;
    final data = await _auth.authorizedOnce((token) => _transport.sendVisit(
        'POST', '/api/v1/visits/$value/amend',
        bearer: token, tenantId: tenant, locationId: location, body: body));
    return Visit.detailFromJson(data);
  }
}

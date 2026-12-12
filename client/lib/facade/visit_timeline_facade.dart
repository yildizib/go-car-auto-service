import '../core/api_contract.dart';
import '../core/visit_timeline.dart';
import 'staff_auth_facade.dart';
import 'staff_auth_transport.dart';

class VisitTimelineFacade {
  VisitTimelineFacade(this._auth, this._transport);
  final StaffAuthFacade _auth;
  final StaffHttpTransport _transport;

  Future<List<TimelineSummary>> list(
    String tenant,
    String location,
    String visit, {
    String? from,
    String? to,
    int offset = 0,
  }) async {
    final id = DecimalId(visit).value;
    final path = Uri(
      path: '/api/v1/visits/$id/timeline',
      queryParameters: {
        'limit': '25',
        'offset': '$offset',
        if (from != null) 'from': from,
        if (to != null) 'to': to,
      },
    );
    final json = await _auth.authorized(
      (token) => _transport.sendVisit(
        'GET',
        path.toString(),
        bearer: token,
        tenantId: tenant,
        locationId: location,
      ),
    );
    return (json['items'] as List)
        .map(
          (value) =>
              TimelineSummary.fromJson(Map<String, Object?>.from(value as Map)),
        )
        .toList(growable: false);
  }

  Future<TimelineDetail> detail(
    String tenant,
    String location,
    String visit,
    String requestId,
  ) async {
    final id = DecimalId(visit).value;
    if (!RegExp(
      r'^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$',
    ).hasMatch(requestId)) {
      throw const FormatException('Invalid request ID');
    }
    final result = TimelineDetail.fromJson(
      await _auth.authorized(
        (token) => _transport.sendVisit(
          'GET',
          '/api/v1/visits/$id/timeline/$requestId',
          bearer: token,
          tenantId: tenant,
          locationId: location,
        ),
      ),
    );
    if (result.requestId.toLowerCase() != requestId.toLowerCase()) {
      throw const FormatException('Mismatched action');
    }
    return result;
  }
}

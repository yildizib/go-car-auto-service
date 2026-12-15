import '../core/api_contract.dart';
import '../core/service_history.dart';
import 'staff_auth_facade.dart';
import 'staff_auth_transport.dart';

class ServiceHistoryFacade {
  ServiceHistoryFacade(this._auth, this._transport);

  final StaffAuthFacade _auth;
  final StaffHttpTransport _transport;

  Future<List<HistoryVisit>> visits(String tenant, String location,
      HistorySubject subject, Map<String, String> query) async {
    final items = await _list(tenant, location, subject, 'visits', query);
    return items.map(HistoryVisit.fromJson).toList(growable: false);
  }

  Future<List<HistoryAssociation>> associations(String tenant, String location,
      HistorySubject subject, Map<String, String> query) async {
    final items = await _list(tenant, location, subject, 'associations', query);
    return items.map(HistoryAssociation.fromJson).toList(growable: false);
  }

  Future<Iterable<Map<String, Object?>>> _list(
      String tenant,
      String location,
      HistorySubject subject,
      String collection,
      Map<String, String> query) async {
    final id = DecimalId(subject.id).value;
    final segment =
        subject.kind == HistorySubjectKind.customer ? 'customers' : 'vehicles';
    final path = Uri(
      path: '/api/v1/$segment/$id/history/$collection',
      queryParameters: query,
    );
    final data = await _auth.authorized((token) => _transport.sendHistory(
          path.toString(),
          bearer: token,
          tenantId: tenant,
          locationId: location,
        ));
    return (data['items'] as List).map(
      (item) => Map<String, Object?>.from(item as Map),
    );
  }
}

import '../facade/service_history_facade.dart';
import '../core/service_history.dart';

export '../core/api_contract.dart' show ApiFailure;
export '../core/service_history.dart';

class ServiceHistoryService {
  ServiceHistoryService(this._facade);

  final ServiceHistoryFacade _facade;

  Future<List<HistoryVisit>> visits(String tenant, String location,
          HistorySubject subject, Map<String, String> query) =>
      _facade.visits(tenant, location, subject, query);

  Future<List<HistoryAssociation>> associations(String tenant, String location,
          HistorySubject subject, Map<String, String> query) =>
      _facade.associations(tenant, location, subject, query);
}

import '../core/api_contract.dart';
import '../core/amendment_preview.dart';
import '../core/visit.dart';
import '../facade/visit_facade.dart';
export '../core/visit.dart';
export '../core/amendment_preview.dart';

class VisitException implements Exception {
  const VisitException(this.statusCode);
  final int statusCode;
}

class VisitService {
  VisitService(this._facade);
  final VisitFacade _facade;
  Future<T> _run<T>(Future<T> Function() action) async {
    try {
      return await action();
    } on ApiFailure catch (e) {
      throw VisitException(e.statusCode);
    }
  }

  Future<List<Visit>> list(String tenant, String location,
          {String? locationId,
          String? status,
          String? from,
          String? to,
          int offset = 0}) =>
      _run(() => _facade.list(tenant, location,
          locationId: locationId,
          status: status,
          from: from,
          to: to,
          offset: offset));
  Future<Visit> detail(String tenant, String location, String id) =>
      _run(() => _facade.detail(tenant, location, id));
  Future<Visit> update(String tenant, String location, String id,
          Map<String, Object?> body) =>
      _run(() => _facade.update(tenant, location, id, body));

  Future<Visit> finalize(String tenant, String location, String id,
          VisitLifecycle action, Map<String, Object?> body) =>
      _run(() => _facade.finalize(tenant, location, id, action, body));

  Future<({Visit source, Visit destination})> transfer(String tenant,
          String location, String id, Map<String, Object?> body) =>
      _run(() => _facade.transfer(tenant, location, id, body));

  Future<AmendmentPreview> previewAmendment(String tenant, String location,
          String id, Map<String, Object?> body) =>
      _run(() => _facade.previewAmendment(tenant, location, id, body));

  Future<Visit> amend(String tenant, String location, String id,
          Map<String, Object?> body) =>
      _run(() => _facade.amend(tenant, location, id, body));
}

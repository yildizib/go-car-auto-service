import '../core/api_contract.dart';
import '../core/maintenance_operation.dart';
import 'staff_auth_facade.dart';
import 'maintenance_operation_transport.dart';

class MaintenanceOperationFacade {
  MaintenanceOperationFacade(this._auth, this._transport);
  final StaffAuthFacade _auth;
  final MaintenanceOperationTransport _transport;
  void close() => _transport.close();

  String _path(String visit, [String? operation, String? item]) {
    final v = DecimalId(visit).value;
    final o = operation == null ? '' : '/${DecimalId(operation).value}';
    final i = item == null ? '' : '/items/${DecimalId(item).value}';
    return '/api/v1/visits/$v/operations$o$i';
  }

  Future<List<MaintenanceOperation>> list(
      String tenant, String location, String visit) async {
    final data = await _auth.authorized((token) => _transport.send(
        'GET', _path(visit),
        bearer: token, tenantId: tenant, locationId: location));
    return (data['items'] as List)
        .map((v) =>
            MaintenanceOperation.fromJson(Map<String, Object?>.from(v as Map)))
        .toList(growable: false);
  }

  Future<MaintenanceDetail> detail(String tenant, String location, String visit,
          String operation) async =>
      MaintenanceDetail.fromJson(await _auth.authorized((token) =>
          _transport.send('GET', _path(visit, operation),
              bearer: token, tenantId: tenant, locationId: location)));
  Future<MaintenanceDetail> create(String tenant, String location, String visit,
          String revision, String? note) =>
      _write('POST', tenant, location, _path(visit),
          {'revisionId': DecimalId(revision).value, 'note': note});
  Future<MaintenanceDetail> update(String tenant, String location, String visit,
          String operation, String version, String? note) =>
      _write('PATCH', tenant, location, _path(visit, operation),
          {'version': DecimalId(version).value, 'note': note});
  Future<MaintenanceDetail> createFree(String tenant, String location,
          String visit, FreeOperationContent content) =>
      _write('POST', tenant, location, _path(visit),
          {'kind': 'free', 'title': content.title, 'note': content.note});
  Future<MaintenanceDetail> updateFree(
          String tenant,
          String location,
          String visit,
          String operation,
          String version,
          FreeOperationContent content) =>
      _write('PATCH', tenant, location, _path(visit, operation), {
        'version': DecimalId(version).value,
        'title': content.title,
        'note': content.note,
      });
  Future<MaintenanceDetail> updateItem(
          String tenant,
          String location,
          String visit,
          String operation,
          String operationVersion,
          String item,
          String version,
          String status,
          String? reason) =>
      _write('PATCH', tenant, location, _path(visit, operation, item), {
        'operationVersion': DecimalId(operationVersion).value,
        'version': DecimalId(version).value,
        'status': status,
        'notApplicableReason': reason
      });
  Future<MaintenanceDetail> _write(String method, String tenant,
          String location, String path, Map<String, Object?> body) =>
      _auth.authorizedOnce((token) async => MaintenanceDetail.fromJson(
          await _transport.send(method, path,
              bearer: token,
              tenantId: tenant,
              locationId: location,
              body: body)));
}

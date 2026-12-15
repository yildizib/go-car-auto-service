import '../core/maintenance_operation.dart';
import '../core/operation_part.dart';
import '../facade/maintenance_operation_facade.dart';
export '../core/api_contract.dart' show ApiFailure;
export '../core/maintenance_operation.dart';
export '../core/operation_part.dart';
export '../core/staff_auth.dart'
    show StaffNetworkException, StaffProtocolException;

class MaintenanceOperationService {
  MaintenanceOperationService(this._facade);
  final MaintenanceOperationFacade _facade;
  void close() => _facade.close();
  Future<List<OperationPart>> parts(
          String tenant, String location, String visit, String operation,
          {required int offset}) =>
      _facade.parts(tenant, location, visit, operation, offset: offset);

  Future<void> changePart(String tenant, String location, String visit,
          String operation, OperationPartInput? input,
          {OperationPart? existing}) =>
      _facade.changePart(tenant, location, visit, operation, input,
          existing: existing);

  Future<List<MaintenanceOperation>> list(
          String tenant, String location, String visit) =>
      _facade.list(tenant, location, visit);
  Future<MaintenanceDetail> detail(
          String tenant, String location, String visit, String operation) =>
      _facade.detail(tenant, location, visit, operation);
  Future<MaintenanceDetail> create(String tenant, String location, String visit,
          String revision, String? note) =>
      _facade.create(tenant, location, visit, revision, note);
  Future<MaintenanceDetail> update(String tenant, String location, String visit,
          String operation, String version, String? note) =>
      _facade.update(tenant, location, visit, operation, version, note);
  Future<void> voidOperation(String tenant, String location, String visit,
          String operation, String version) =>
      _facade.voidOperation(tenant, location, visit, operation, version);
  Future<MaintenanceDetail> createFree(String tenant, String location,
          String visit, FreeOperationContent content) =>
      _facade.createFree(tenant, location, visit, content);
  Future<MaintenanceDetail> updateFree(
          String tenant,
          String location,
          String visit,
          String operation,
          String version,
          FreeOperationContent content) =>
      _facade.updateFree(tenant, location, visit, operation, version, content);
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
      _facade.updateItem(tenant, location, visit, operation, operationVersion,
          item, version, status, reason);
}

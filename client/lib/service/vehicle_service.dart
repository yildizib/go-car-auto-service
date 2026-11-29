import '../core/api_contract.dart';
import '../facade/vehicle_facade.dart';
import '../core/vehicle.dart';
export '../core/vehicle.dart';

class VehicleException implements Exception {
  const VehicleException(this.statusCode);
  final int statusCode;
}

class VehicleService {
  VehicleService(this._facade);
  final VehicleFacade _facade;
  Future<T> _run<T>(Future<T> Function() action) async {
    try {
      return await action();
    } on ApiFailure catch (error) {
      throw VehicleException(error.statusCode);
    }
  }

  Future<List<Vehicle>> search(
    String tenant,
    String location,
    String query, {
    int offset = 0,
  }) =>
      _run(() => _facade.search(tenant, location, query, offset: offset));
  Future<Vehicle> detail(String tenant, String location, String id) =>
      _run(() => _facade.detail(tenant, location, id));
  Future<Map<String, Object?>> write(
    String method,
    String path,
    String tenant,
    String location,
    Map<String, Object?> body,
  ) =>
      _run(() => _facade.request(method, path, tenant, location, body: body));
}

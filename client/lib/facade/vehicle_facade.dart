import '../core/vehicle.dart';
import 'staff_auth_facade.dart';
import 'staff_auth_transport.dart';

class VehicleFacade {
  VehicleFacade(this._auth, this._transport);
  final StaffAuthFacade _auth;
  final StaffHttpTransport _transport;

  Future<Map<String, Object?>> request(
    String method,
    String path,
    String tenant,
    String location, {
    Map<String, Object?>? body,
  }) =>
      _auth.authorized(
        (token) => _transport.sendVehicle(
          method,
          path,
          bearer: token,
          tenantId: tenant,
          locationId: location,
          body: body,
        ),
      );

  Future<List<Vehicle>> search(
    String tenant,
    String location,
    String query, {
    int offset = 0,
  }) async {
    final uri = Uri(
      path: '/api/v1/vehicles',
      queryParameters: {'search': query, 'limit': '25', 'offset': '$offset'},
    );
    final json = await request('GET', uri.toString(), tenant, location);
    return (json['items'] as List)
        .map((item) => Vehicle.fromJson(Map<String, Object?>.from(item as Map)))
        .toList(growable: false);
  }

  Future<Vehicle> detail(String tenant, String location, String id) async {
    final result = Vehicle.fromJson(
      await request('GET', '/api/v1/vehicles/$id', tenant, location),
    );
    if (result.delivered == null) {
      throw const FormatException('Missing delivery state');
    }
    return result;
  }
}

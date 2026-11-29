import '../core/customer.dart';
import 'staff_auth_facade.dart';
import 'staff_auth_transport.dart';

class CustomerFacade {
  CustomerFacade(this._auth, this._transport);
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
        (token) => _transport.sendCustomer(
          method,
          path,
          bearer: token,
          tenantId: tenant,
          locationId: location,
          body: body,
        ),
      );

  Future<List<Customer>> search(
    String tenant,
    String location,
    String query, {
    bool suggestions = false,
    int offset = 0,
  }) async {
    final uri = Uri(
      path: '/api/v1/customers${suggestions ? '/suggestions' : ''}',
      queryParameters: {
        'search': query,
        if (!suggestions) 'limit': '25',
        if (!suggestions) 'offset': '$offset',
      },
    );
    final json = await request('GET', uri.toString(), tenant, location);
    return (json['items'] as List)
        .map((x) => Customer.fromJson(Map<String, Object?>.from(x as Map)))
        .toList(growable: false);
  }

  Future<Customer> detail(String tenant, String location, String id) async =>
      Customer.fromJson(
        await request('GET', '/api/v1/customers/$id', tenant, location),
      );
}

import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:go_electric_client/facade/staff_auth_transport.dart';

void main() {
  test('vehicle transport scopes requests and rejects foreign operations',
      () async {
    http.Request? sent;
    final transport = StaffHttpTransport(Uri.parse('https://example.test'),
        client: MockClient((request) async {
      sent = request;
      return http.Response('{}', 200,
          headers: {'content-type': 'application/json'});
    }));
    await transport.sendVehicle('POST', '/api/v1/vehicles/42/customer',
        bearer: 'secret',
        tenantId: '1',
        locationId: '2',
        body: {'version': '3', 'customerId': '4'});
    expect(sent!.headers['authorization'], 'Bearer secret');
    expect(sent!.headers['X-Tenant-Id'], '1');
    expect(sent!.headers['X-Location-Id'], '2');
    expect(sent!.followRedirects, isFalse);
    expect(
        () => transport.sendVehicle('GET', 'https://evil.test/api/v1/vehicles',
            bearer: 'secret', tenantId: '1', locationId: '2'),
        throwsArgumentError);
    expect(
        () => transport.sendVehicle('POST', '/api/v1/vehicles/1/customer?x=1',
            bearer: 'secret', tenantId: '1', locationId: '2'),
        throwsArgumentError);
    expect(
        () => transport.sendVehicle('DELETE', '/api/v1/vehicles/1',
            bearer: 'secret', tenantId: '1', locationId: '2'),
        throwsArgumentError);
    expect(
        () => transport.sendVehicle('GET', '/api/v1/vehicles',
            bearer: 'secret', tenantId: '01', locationId: '2'),
        throwsFormatException);
    transport.close();
  });
}

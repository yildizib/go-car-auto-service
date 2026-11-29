import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:go_electric_client/facade/staff_auth_transport.dart';

void main() {
  test('appointment operations are scoped and reject unsafe routes', () async {
    http.Request? sent;
    final transport = StaffHttpTransport(Uri.parse('https://example.test'),
        client: MockClient((request) async {
      sent = request;
      return http.Response('{}', 200);
    }));
    await transport.sendAppointment('POST', '/api/v1/appointments/5/cancel',
        bearer: 'token',
        tenantId: '1',
        locationId: '2',
        body: {'version': '3'});
    expect(sent!.headers['X-Tenant-Id'], '1');
    expect(sent!.headers['X-Location-Id'], '2');
    expect(sent!.headers['authorization'], 'Bearer token');
    expect(sent!.followRedirects, false);
    expect(
        () => transport.sendAppointment(
            'POST', '/api/v1/appointments/5/cancel?x=1',
            bearer: 'token', tenantId: '1', locationId: '2'),
        throwsArgumentError);
    expect(
        () => transport.sendAppointment(
            'GET', 'https://evil.test/api/v1/appointments',
            bearer: 'token', tenantId: '1', locationId: '2'),
        throwsArgumentError);
    transport.close();
  });
}

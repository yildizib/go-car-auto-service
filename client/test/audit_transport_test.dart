import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:go_electric_client/facade/staff_auth_transport.dart';

void main() {
  test('audit requests are read only, scoped, and reject foreign routes',
      () async {
    final transport = StaffHttpTransport(Uri.parse('https://example.com'),
        client: MockClient((request) async {
      expect(request.method, 'GET');
      expect(request.headers['x-tenant-id'], '1');
      expect(request.headers['x-location-id'], '2');
      expect(request.url.queryParameters['reason'], 'service & repair');
      return http.Response('{"items":[]}', 200);
    }));
    await transport.sendAudit('/api/v1/audit?reason=service%20%26%20repair',
        bearer: 'x', tenantId: '1', locationId: '2');
    expect(
        () => transport.sendAudit('https:/api/v1/audit',
            bearer: 'x', tenantId: '1', locationId: '2'),
        throwsArgumentError);
    expect(
        () => transport.sendAudit('/api/v1/audit/2?reason=x',
            bearer: 'x', tenantId: '1', locationId: '2'),
        throwsArgumentError);
    transport.close();
  });
}

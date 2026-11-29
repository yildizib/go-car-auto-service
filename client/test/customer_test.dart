import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:go_electric_client/core/customer.dart';
import 'package:go_electric_client/facade/staff_auth_transport.dart';

void main() {
  test('customer IDs and version remain decimal strings and contacts parse',
      () {
    final customer = Customer.fromJson({
      'id': '9223372036854775807',
      'version': '3',
      'kind': 'organization',
      'organizationName': 'Workshop',
      'firstName': null,
      'lastName': null,
      'phone': null,
      'email': null,
      'status': 'active',
      'contacts': [
        {
          'id': '4',
          'version': '1',
          'fullName': 'Ada',
          'phone': '123',
          'email': null,
          'isPrimary': true
        }
      ],
    });
    expect(customer.id, '9223372036854775807');
    expect(customer.name, 'Workshop');
    expect(customer.contacts.single.isPrimary, isTrue);
  });
  test('rejects malformed customer identifiers', () {
    expect(() => Customer.fromJson({'id': '01', 'version': '1'}),
        throwsFormatException);
  });
  test('customer requests bind the bearer and selected tenant and location',
      () async {
    final transport = StaffHttpTransport(Uri.parse('https://example.test'),
        client: MockClient((request) async {
      expect(request.headers['authorization'], 'Bearer token');
      expect(request.headers['X-Tenant-Id'], '1');
      expect(request.headers['X-Location-Id'], '2');
      expect(request.url.queryParameters['search'], 'A&B');
      return http.Response('{"items":[]}', 200);
    }));
    await transport.sendCustomer('GET', '/api/v1/customers?search=A%26B',
        bearer: 'token', tenantId: '1', locationId: '2');
    transport.close();
  });
}

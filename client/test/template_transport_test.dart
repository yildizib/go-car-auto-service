import 'dart:convert';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:go_electric_client/facade/staff_auth_transport.dart';
import 'package:go_electric_client/core/staff_auth.dart';

void main() {
  test('template requests carry bearer and selected context', () async {
    final client = MockClient((request) async {
      expect(request.url.path, '/api/v1/templates/revisions/3/publish');
      expect(request.headers['authorization'], 'Bearer ${'A' * 43}');
      expect(request.headers['x-tenant-id'], '9007199254740993');
      expect(request.headers['x-location-id'], '2');
      expect(jsonDecode(request.body), {'version': '4'});
      return http.Response('{"id":"3"}', 200);
    });
    final transport =
        StaffHttpTransport(Uri.parse('https://example.com'), client: client);
    final result = await transport.sendTemplate(
        'POST', '/api/v1/templates/revisions/3/publish',
        tenantId: '9007199254740993',
        locationId: '2',
        bearer: 'A' * 43,
        body: {'version': '4'});
    expect(result['id'], '3');
    transport.close();
  });

  test('template transport rejects unlisted paths and malformed context', () {
    final transport = StaffHttpTransport(Uri.parse('https://example.com'));
    expect(
        () => transport.sendTemplate('POST', '/api/v1/templates/1/unlisted',
            tenantId: '1', locationId: '2', bearer: 'x'),
        throwsArgumentError);
    expect(
        () => transport.sendTemplate('GET', '/api/v1/templates',
            tenantId: '01', locationId: '2', bearer: 'x'),
        throwsArgumentError);
    expect(
        () => transport.sendTemplate('GET', 'https:/api/v1/templates',
            tenantId: '1', locationId: '2', bearer: 'x'),
        throwsArgumentError);
    transport.close();
  });

  test('larger response limit applies only to template requests', () async {
    var size = 65536;
    final client = MockClient(
        (_) async => http.Response(jsonEncode({'data': 'x' * size}), 200));
    final transport =
        StaffHttpTransport(Uri.parse('https://example.com'), client: client);
    Future<Map<String, Object?>> template() =>
        transport.sendTemplate('GET', '/api/v1/templates',
            tenantId: '1', locationId: '2', bearer: 'x');
    expect((await template())['data'], hasLength(size));
    await expectLater(
        transport.sendCustomer('GET', '/api/v1/customers',
            tenantId: '1', locationId: '2', bearer: 'x'),
        throwsA(isA<StaffProtocolException>()));
    await expectLater(
        transport.sendTenantUsers('GET', '/api/v1/staff/users',
            tenantId: '1', locationId: '2', bearer: 'x'),
        throwsA(isA<StaffProtocolException>()));
    size = 4 * 1024 * 1024;
    await expectLater(template(), throwsA(isA<StaffProtocolException>()));
    transport.close();
  });
}

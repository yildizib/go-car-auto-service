import 'dart:convert';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:go_electric_client/facade/maintenance_operation_transport.dart';
import 'package:go_electric_client/facade/maintenance_operation_facade.dart';
import 'package:go_electric_client/facade/staff_auth_facade.dart';
import 'package:go_electric_client/service/maintenance_operation_service.dart';

class FakeAuth implements StaffAuthFacade {
  @override
  Future<T> authorized<T>(Future<T> Function(String) action) => action('token');
  @override
  Future<T> authorizedOnce<T>(Future<T> Function(String) action) =>
      action('token');
  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

void main() {
  test('facade and service preserve paths, versions and snapshot responses',
      () async {
    final calls = <String>[];
    final operation = {
      'id': '5',
      'version': '2',
      'visitId': '3',
      'kind': 'maintenance',
      'templateRevisionId': '4',
      'note': 'note',
      'createdBy': '7',
      'createdAt': '2026-01-01T00:00:00Z',
      'updatedBy': null,
      'updatedAt': null,
    };
    final transport = MaintenanceOperationTransport(
        Uri.parse('https://example.test'), client: MockClient((request) async {
      calls.add('${request.method} ${request.url.path}');
      if (request.method == 'PATCH' && request.url.path.endsWith('/items/6')) {
        expect(jsonDecode(request.body), {
          'operationVersion': '2',
          'version': '1',
          'status': 'done',
          'notApplicableReason': null
        });
      }
      return http.Response(
          jsonEncode(request.method == 'GET' &&
                  request.url.path.endsWith('/operations')
              ? {
                  'items': [operation]
                }
              : {'operation': operation, 'items': []}),
          200);
    }));
    final service = MaintenanceOperationService(
        MaintenanceOperationFacade(FakeAuth(), transport));
    expect((await service.list('1', '2', '3')).single.id, '5');
    expect((await service.detail('1', '2', '3', '5')).operation.version, '2');
    await service.create('1', '2', '3', '4', 'note');
    await service.update('1', '2', '3', '5', '2', 'note');
    await service.updateItem('1', '2', '3', '5', '2', '6', '1', 'done', null);
    expect(calls, [
      'GET /api/v1/visits/3/operations',
      'GET /api/v1/visits/3/operations/5',
      'POST /api/v1/visits/3/operations',
      'PATCH /api/v1/visits/3/operations/5',
      'PATCH /api/v1/visits/3/operations/5/items/6'
    ]);
    transport.close();
  });
  test('sends only operation requests with selected context and no redirects',
      () async {
    final transport = MaintenanceOperationTransport(
        Uri.parse('https://example.test'), client: MockClient((request) async {
      expect(request.followRedirects, isFalse);
      expect(request.headers['authorization'], 'Bearer token');
      expect(request.headers['x-tenant-id'], '1');
      expect(request.headers['x-location-id'], '2');
      expect(jsonDecode(request.body), {'version': '1'});
      return http.Response('{"items":[]}', 200);
    }));
    expect(
        await transport.send('PATCH', '/api/v1/visits/3/operations/4',
            bearer: 'token',
            tenantId: '1',
            locationId: '2',
            body: {'version': '1'}),
        {'items': []});
    await expectLater(
        transport.send('GET', '/api/v1/visits/3/operations/4?x=1',
            bearer: 'token', tenantId: '1', locationId: '2'),
        throwsArgumentError);
    transport.close();
  });
  test('propagates conflict envelopes for stale reload', () async {
    final transport =
        MaintenanceOperationTransport(Uri.parse('https://example.test'),
            client: MockClient((_) async => http.Response(
                jsonEncode({
                  'statusCode': 409,
                  'message': 'Conflict',
                  'requestId': '00000000-0000-4000-8000-000000000000',
                  'path': '/api/v1/visits/3/operations/4'
                }),
                409)));
    await expectLater(
        transport.send('PATCH', '/api/v1/visits/3/operations/4',
            bearer: 'token', tenantId: '1', locationId: '2'),
        throwsA(isA<ApiFailure>().having((e) => e.statusCode, 'status', 409)));
    transport.close();
  });
}

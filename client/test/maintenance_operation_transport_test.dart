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
  test('operation void sends only the current version to its scoped path',
      () async {
    final transport = MaintenanceOperationTransport(
      Uri.parse('https://example.com'),
      client: MockClient((request) async {
        expect(request.method, 'POST');
        expect(request.url.path, '/api/v1/visits/3/operations/4/void');
        expect(request.headers['x-tenant-id'], '1');
        expect(request.headers['x-location-id'], '2');
        expect(jsonDecode(request.body), {'version': '8'});
        return http.Response('{"id":"4","version":"9"}', 200);
      }),
    );
    addTearDown(transport.close);
    final facade = MaintenanceOperationFacade(FakeAuth(), transport);
    await facade.voidOperation('1', '2', '3', '4', '8');
  });

  test('part writes carry only validated fields and the selected part version',
      () async {
    const row = {
      'id': '8',
      'operationId': '4',
      'version': '2',
      'name': 'Seal',
      'quantity': '1.5',
      'code': null
    };
    final requests = <http.Request>[];
    final transport = MaintenanceOperationTransport(
        Uri.parse('https://example.test'), client: MockClient((request) async {
      requests.add(request);
      if (request.method == 'GET') {
        return http.Response(
            jsonEncode({
              'items': [row]
            }),
            200);
      }
      return http.Response(jsonEncode(row), 200);
    }));
    addTearDown(transport.close);
    final service = MaintenanceOperationService(
        MaintenanceOperationFacade(FakeAuth(), transport));
    final existing =
        (await service.parts('1', '2', '3', '4', offset: 25)).single;
    final input = OperationPartInput.parse(' Seal ', '', '1.5')!;
    await service.changePart('1', '2', '3', '4', input);
    await service.changePart('1', '2', '3', '4', input, existing: existing);
    await service.changePart('1', '2', '3', '4', null, existing: existing);
    expect(requests.map((request) => '${request.method} ${request.url.path}'), [
      'GET /api/v1/visits/3/operations/4/parts',
      'POST /api/v1/visits/3/operations/4/parts',
      'PATCH /api/v1/visits/3/operations/4/parts/8',
      'POST /api/v1/visits/3/operations/4/parts/8/void',
    ]);
    expect(requests.first.url.queryParameters, {'limit': '25', 'offset': '25'});
    expect(jsonDecode(requests[1].body),
        {'name': 'Seal', 'code': null, 'quantity': '1.5'});
    expect(jsonDecode(requests[2].body),
        {'version': '2', 'name': 'Seal', 'code': null, 'quantity': '1.5'});
    expect(jsonDecode(requests.last.body), {'version': '2'});
  });

  test('free create and update use the shared wire contract', () async {
    final calls = <String>[];
    final transport = MaintenanceOperationTransport(
        Uri.parse('https://example.test'), client: MockClient((request) async {
      calls.add('${request.method} ${request.url.path}');
      final common = {'title': 'Repair', 'note': 'Adjusted the latch'};
      expect(
          jsonDecode(request.body),
          request.method == 'POST'
              ? {'kind': 'free', ...common}
              : {'version': '19', ...common});
      return http.Response(
          jsonEncode({
            'operation': {
              'id': '5',
              'visitId': '3',
              'version': request.method == 'POST' ? '19' : '20',
              'kind': 'free',
              'templateRevisionId': null,
              ...common,
              'createdBy': '7',
              'createdAt': '2026-01-01T00:00:00Z',
            },
            'items': [],
          }),
          200);
    }));
    final service = MaintenanceOperationService(
        MaintenanceOperationFacade(FakeAuth(), transport));
    addTearDown(service.close);
    final content =
        FreeOperationContent.validate('  Repair ', '\nAdjusted the latch  ')!;
    final created = await service.createFree('1', '2', '3', content);
    final updated = await service.updateFree('1', '2', '3',
        created.operation.id, created.operation.version, content);
    expect(created.operation.isFree, isTrue);
    expect(created.operation.revisionId, isNull);
    expect(updated.operation.title, 'Repair');
    expect(updated.operation.version, '20');
    expect(updated.items, isEmpty);
    expect(calls, [
      'POST /api/v1/visits/3/operations',
      'PATCH /api/v1/visits/3/operations/5',
    ]);
  });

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

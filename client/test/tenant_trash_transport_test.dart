import 'dart:convert';

import 'package:flutter_test/flutter_test.dart';
import 'package:go_electric_client/core/tenant_trash.dart';
import 'package:go_electric_client/facade/staff_auth_transport.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';

void main() {
  test('all record types use scoped list, detail and versioned restore routes',
      () async {
    const paths = {
      TrashKind.customers: 'customers',
      TrashKind.vehicles: 'vehicles',
      TrashKind.appointments: 'appointments',
      TrashKind.roles: 'roles',
      TrashKind.drafts: 'template-revisions',
      TrashKind.operations: 'operations',
      TrashKind.parts: 'operation-parts',
      TrashKind.media: 'media-links',
    };
    const id = '9007199254740993';
    final requests = <http.Request>[];
    final transport = StaffHttpTransport(
      Uri.parse('https://example.com'),
      client: MockClient((request) async {
        expect(request.headers['x-tenant-id'], '1');
        expect(request.headers['x-location-id'], '2');
        expect(request.headers['authorization'], 'Bearer token');
        requests.add(request);
        return http.Response('{}', 200);
      }),
    );
    addTearDown(transport.close);

    for (final kind in TrashKind.values) {
      final base = '/api/v1/trash/${paths[kind]}';
      await transport.sendTrash(kind,
          bearer: 'token', tenantId: '1', locationId: '2', offset: 25);
      await transport.sendTrash(kind,
          bearer: 'token', tenantId: '1', locationId: '2', id: id);
      await transport.sendTrash(kind,
          bearer: 'token',
          tenantId: '1',
          locationId: '2',
          id: id,
          version: '3');

      expect(requests.map((request) => request.method), ['GET', 'GET', 'POST']);
      expect(requests.map((request) => request.url.path),
          [base, '$base/$id', '$base/$id/restore']);
      expect(
          requests.first.url.queryParameters, {'limit': '25', 'offset': '25'});
      expect(jsonDecode(requests.last.body), {'version': '3'});
      requests.clear();
    }
  });
}

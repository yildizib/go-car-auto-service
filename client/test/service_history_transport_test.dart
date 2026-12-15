import 'dart:convert';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_electric_client/facade/service_history_facade.dart';
import 'package:go_electric_client/facade/staff_auth_facade.dart';
import 'package:go_electric_client/facade/staff_auth_transport.dart';
import 'package:go_electric_client/service/service_history_service.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'intake_transport_test.dart' show Store;

void main() {
  test('history transport preserves actual location and restricts scoped reads',
      () async {
    final requests = <http.Request>[];
    const reference = {
      'customerId': '3',
      'customerName': 'Fleet at intake',
      'customerDeleted': false,
      'vehicleId': '4',
      'plate': 'ABC',
      'vehicleDeleted': true,
    };
    final transport = StaffHttpTransport(Uri.parse('https://example.test'),
        client: MockClient((request) async {
      requests.add(request);
      return http.Response(
          jsonEncode({
            'items': [
              if (request.url.path.endsWith('/visits'))
                {
                  ...reference,
                  'id': '8',
                  'version': '2',
                  'locationId': '9',
                  'locationName': 'North workshop',
                  'status': 'closed',
                  'createdAt': '2026-11-26T08:30:00.123456Z',
                  'closedAt': '2026-11-27T08:30:00.000000Z',
                }
              else
                {
                  ...reference,
                  'id': '6',
                  'customerKind': 'organization',
                  'validFrom': '2026-11-26T08:30:00.000000Z',
                  'validTo': '2026-11-27T08:30:00.000000Z',
                },
            ],
          }),
          200);
    }));
    addTearDown(transport.close);
    final service = ServiceHistoryService(
        ServiceHistoryFacade(StaffAuthFacade(transport, Store()), transport));

    final visits = await service.visits('1', '2',
        (kind: HistorySubjectKind.customer, id: '3'), {'locationId': '9'});
    expect(visits.single.visit.locationId, '9');
    expect(visits.single.locationName, 'North workshop');
    expect(visits.single.reference.vehicleDeleted, isTrue);
    final links = await service.associations('1', '2',
        (kind: HistorySubjectKind.vehicle, id: '4'), {'state': 'prior'});
    expect(links.single.reference.customerKind, 'organization');
    expect(links.single.validTo, DateTime.utc(2026, 11, 27, 8, 30));
    expect(requests.map((request) => request.url.path), [
      '/api/v1/customers/3/history/visits',
      '/api/v1/vehicles/4/history/associations',
    ]);
    expect(requests[0].url.queryParameters, {'locationId': '9'});
    expect(requests[1].url.queryParameters, {'state': 'prior'});
    for (final request in requests) {
      expect(request.method, 'GET');
      expect(request.headers['X-Tenant-Id'], '1');
      expect(request.headers['X-Location-Id'], '2');
      expect(request.followRedirects, isFalse);
    }
    for (final path in [
      '/api/v1/customers/3/history/visits?state=prior',
      '/api/v1/vehicles/4/history/associations?state=prior&state=current',
      '/api/v1/vehicles/04/history/associations',
      'https://example.test/api/v1/vehicles/4/history/visits',
    ]) {
      expect(
          () => transport.sendHistory(path,
              bearer: 'token', tenantId: '1', locationId: '2'),
          throwsArgumentError);
    }
    expect(requests, hasLength(2));
  });
}

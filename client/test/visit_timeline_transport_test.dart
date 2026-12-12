import 'dart:convert';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:go_electric_client/facade/staff_auth_facade.dart';
import 'package:go_electric_client/facade/staff_auth_transport.dart';
import 'package:go_electric_client/facade/visit_timeline_facade.dart';
import 'package:go_electric_client/service/visit_timeline_service.dart';
import 'intake_transport_test.dart' show Store;

void main() {
  test('timeline reads use selected context and grouped routes', () async {
    final calls = <http.Request>[];
    const id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
    final transport = StaffHttpTransport(Uri.parse('https://example.test'),
        client: MockClient((request) async {
      calls.add(request);
      return http.Response(
          jsonEncode(request.url.path.endsWith(id)
              ? {
                  'requestId': id,
                  'createdAt': '2026-01-02T00:00:00Z',
                  'actorName': 'Actor',
                  'events': [
                    {
                      'id': '1',
                      'action': 'visit.update_open',
                      'subjectType': 'service_visit',
                      'createdAt': '2026-01-02T00:00:00Z',
                      'actorName': 'Actor',
                      'before': <String, Object?>{},
                      'after': <String, Object?>{},
                    }
                  ]
                }
              : {'items': [], 'nextCursor': null}),
          200);
    }));
    final facade =
        VisitTimelineFacade(StaffAuthFacade(transport, Store()), transport);
    final service = VisitTimelineService(facade);
    await service.list('1', '2', '9',
        from: '2026-01-01T00:00:00Z', cursor: 'YWJj');
    await service.detail('1', '2', '9', id);
    expect(calls[0].url.path, '/api/v1/visits/9/timeline');
    expect(calls[0].url.queryParameters,
        {'limit': '25', 'cursor': 'YWJj', 'from': '2026-01-01T00:00:00Z'});
    expect(calls[1].url.path, '/api/v1/visits/9/timeline/$id');
    expect(calls[0].headers['X-Tenant-Id'], '1');
    expect(calls[0].headers['X-Location-Id'], '2');
    expect(calls[0].followRedirects, false);
    expect(
        () => transport.sendVisit('PATCH', '/api/v1/visits/9/timeline/$id',
            bearer: 'token', tenantId: '1', locationId: '2'),
        throwsArgumentError);
    transport.close();
  });

  test('forbidden response is exposed as a service permission error', () async {
    const requestId = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
    final transport = StaffHttpTransport(Uri.parse('https://example.test'),
        client: MockClient((request) async => http.Response(
            jsonEncode({
              'statusCode': 403,
              'message': 'Forbidden',
              'requestId': requestId,
              'path': request.url.path,
            }),
            403)));
    final service = VisitTimelineService(
        VisitTimelineFacade(StaffAuthFacade(transport, Store()), transport));
    await expectLater(
        service.list('1', '2', '9'),
        throwsA(isA<TimelineException>()
            .having((error) => error.statusCode, 'statusCode', 403)));
    transport.close();
  });

  test('rejects malformed IDs and mismatched detail responses', () async {
    const requested = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
    final transport = StaffHttpTransport(Uri.parse('https://example.test'),
        client: MockClient((request) async => http.Response(
            jsonEncode({
              'requestId': 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',
              'createdAt': '2026-01-02T00:00:00Z',
              'actorName': 'Actor',
              'events': [
                {
                  'id': '1',
                  'action': 'visit.update_open',
                  'subjectType': 'service_visit',
                  'createdAt': '2026-01-02T00:00:00Z',
                  'actorName': 'Actor',
                  'before': <String, Object?>{},
                  'after': <String, Object?>{},
                }
              ]
            }),
            200)));
    final facade =
        VisitTimelineFacade(StaffAuthFacade(transport, Store()), transport);
    await expectLater(
        facade.detail('1', '2', '9', requested), throwsFormatException);
    await expectLater(
        facade.detail('1', '2', '9', '../bad'), throwsFormatException);
    transport.close();
  });
}

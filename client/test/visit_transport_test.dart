import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:go_electric_client/core/api_contract.dart';
import 'package:go_electric_client/facade/staff_auth_facade.dart';
import 'package:go_electric_client/facade/staff_auth_transport.dart';
import 'package:go_electric_client/facade/visit_facade.dart';
import 'intake_transport_test.dart' show Store;

void main() {
  test('edit is scoped and never replayed after 401', () async {
    var calls = 0;
    http.Request? sent;
    final transport = StaffHttpTransport(Uri.parse('https://example.test'),
        client: MockClient((request) async {
      calls++;
      sent = request;
      return http.Response(
          '{"statusCode":401,"message":"Invalid session","requestId":"00000000-0000-4000-8000-000000000001","path":"/api/v1/visits/8"}',
          401);
    }));
    final facade = VisitFacade(StaffAuthFacade(transport, Store()), transport);
    await expectLater(facade.update('1', '2', '8', {'version': '1'}),
        throwsA(isA<ApiFailure>()));
    expect(calls, 1);
    expect(sent!.headers['X-Tenant-Id'], '1');
    expect(sent!.headers['X-Location-Id'], '2');
    expect(sent!.followRedirects, false);
    expect(
        () => transport.sendVisit('PATCH', '/api/v1/visits/8?x=1',
            bearer: 'token', tenantId: '1', locationId: '2'),
        throwsArgumentError);
    transport.close();
  });
}

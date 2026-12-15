import 'dart:convert';

import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:go_electric_client/core/api_contract.dart';
import 'package:go_electric_client/core/staff_auth.dart';
import 'package:go_electric_client/facade/staff_auth_facade.dart';
import 'package:go_electric_client/facade/staff_auth_transport.dart';
import 'package:go_electric_client/facade/intake_facade.dart';
import 'package:go_electric_client/service/intake_service.dart';

class Store implements StaffCredentialStore {
  @override
  Future<StaffCredentials?> read() async =>
      StaffCredentials('A' * 43, 'B' * 43);
  @override
  Future<void> clear() async {}
  @override
  Future<void> replace(StaffCredentials credentials) async {}
}

void main() {
  test('capture confirmation validates the scoped response and provenance',
      () async {
    final response = <String, Object?>{
      'id': '9',
      'visitId': '8',
      'fieldName': 'odometer',
      'decision': 'corrected',
      'confirmedValue': '10',
      'ocrCandidate': '11',
      'assetId': '5',
      'createdBy': '6',
      'createdAt': '2026-12-15T18:00:00Z',
    };
    http.Request? sent;
    final transport = StaffHttpTransport(Uri.parse('https://example.test'),
        client: MockClient((request) async {
      sent = request;
      return http.Response(jsonEncode(response), 200);
    }));
    addTearDown(transport.close);
    final facade = IntakeFacade(StaffAuthFacade(transport, Store()), transport);
    final capture = IntakeCaptureValue(IntakeCaptureField.odometer, '10', '11');

    await facade.confirmCapture('1', '2', '8', capture, '5');
    expect(sent!.method, 'POST');
    expect(sent!.url.path, '/api/v1/intake/8/captures');
    expect(sent!.headers['X-Tenant-Id'], '1');
    expect(sent!.headers['X-Location-Id'], '2');
    expect(jsonDecode(sent!.body), {
      'fieldName': 'odometer',
      'decision': 'corrected',
      'confirmedValue': '10',
      'ocrCandidate': '11',
      'assetId': '5',
    });

    for (final mismatch in {'assetId': '7', 'createdBy': 6}.entries) {
      final original = response[mismatch.key];
      response[mismatch.key] = mismatch.value;
      await expectLater(facade.confirmCapture('1', '2', '8', capture, '5'),
          throwsFormatException);
      response[mismatch.key] = original;
    }
  });

  test('resolution preview is scoped and accepts only canonical decimal IDs',
      () async {
    http.Request? sent;
    final transport = StaffHttpTransport(Uri.parse('https://example.test'),
        client: MockClient((request) async {
      sent = request;
      return http.Response(
          '{"customerId":"3","vehicleId":"4","customerName":"Name","plate":"ABC","locationId":"2"}',
          200);
    }));
    final facade = IntakeFacade(StaffAuthFacade(transport, Store()), transport);
    final preview = await facade.resolve('1', '2', '3', '4');
    expect(preview.customerName, 'Name');
    expect(sent!.url.path, '/api/v1/intake/preview');
    expect(sent!.url.queryParameters, {'customerId': '3', 'vehicleId': '4'});
    expect(sent!.headers['X-Tenant-Id'], '1');
    expect(sent!.headers['X-Location-Id'], '2');
    expect(sent!.followRedirects, false);
    for (final path in [
      '/api/v1/intake/preview?customerId=3&vehicleId=4&x=1',
      '/api/v1/intake/preview?customerId=03&vehicleId=4',
      '/api/v1/intake/preview?customerId=3&vehicleId=9223372036854775808',
      '/api/v1/intake/preview?customerId=3&customerId=4&vehicleId=4',
    ]) {
      expect(
          () => transport.sendIntake('GET', path,
              bearer: 'token', tenantId: '1', locationId: '2'),
          throwsA(anyOf(isA<ArgumentError>(), isA<FormatException>())));
    }
    transport.close();
  });
  test('intake transport scopes routes and never replays a rejected mutation',
      () async {
    var calls = 0;
    http.Request? sent;
    final transport = StaffHttpTransport(Uri.parse('https://example.test'),
        client: MockClient((request) async {
      calls++;
      sent = request;
      return http.Response(
          '{"statusCode":401,"message":"Invalid session","requestId":"00000000-0000-4000-8000-000000000001","path":"/api/v1/intake"}',
          401);
    }));
    final facade = IntakeFacade(StaffAuthFacade(transport, Store()), transport);
    await expectLater(facade.create('1', '2', {'customerId': '3'}),
        throwsA(isA<ApiFailure>()));
    expect(calls, 1);
    expect(sent!.headers['X-Tenant-Id'], '1');
    expect(sent!.headers['X-Location-Id'], '2');
    expect(sent!.followRedirects, false);
    expect(
        () => transport.sendIntake('POST', '/api/v1/intake?x=1',
            bearer: 'token', tenantId: '1', locationId: '2'),
        throwsArgumentError);
    expect(
        () => transport.sendIntake(
            'GET', 'https://evil.test/api/v1/intake/appointments/1/preview',
            bearer: 'token', tenantId: '1', locationId: '2'),
        throwsArgumentError);
    transport.close();
  });
}

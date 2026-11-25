import 'package:flutter_test/flutter_test.dart';
import 'package:go_electric_client/core/api_contract.dart';
import 'package:go_electric_client/core/context.dart';
import 'package:go_electric_client/facade/health_facade.dart';
import 'package:go_electric_client/service/health_service.dart';
import 'package:go_electric_client/ui_service/health_controller.dart';

class FakeApi implements ApiClient {
  String? requested;
  @override
  Future<Object?> request(String method, String path) async {
    requested = '$method $path';
    return {'status': 'ok'};
  }
}

void main() {
  test('IDs are lossless and bounded', () {
    expect(DecimalId('9007199254740993').value, '9007199254740993');
    expect(() => DecimalId('9223372036854775808'), throwsFormatException);
    expect(() => DecimalId('01'), throwsFormatException);
  });
  test('error envelope is validated and keeps common error states', () {
    Map<String, Object?> error(int code) => {
          'statusCode': code,
          'message': 'error',
          'requestId': '00000000-0000-4000-8000-000000000001',
          'path': '/api/v1/example',
          'futureField': true
        };
    final unauthorized = ApiFailure.fromJson(error(401));
    final forbidden = ApiFailure.fromJson(error(403));
    final conflict = ApiFailure.fromJson(error(409));
    expect(unauthorized.isUnauthorized, isTrue);
    expect(forbidden.isForbidden, isTrue);
    expect(conflict.isConflict, isTrue);
    expect(conflict.path, '/api/v1/example');
    for (final value in [
      null,
      {},
      {...error(409), 'statusCode': '409'},
      {...error(409), 'requestId': 'invalid'},
      {...error(409), 'path': 42},
      {...error(409), 'message': ''}
    ]) {
      expect(() => ApiFailure.fromJson(value), throwsFormatException);
    }
  });
  test('UTC timestamps and appointment offsets', () {
    expect(parseUtcInstant('2026-11-26T08:30:00Z').isUtc, isTrue);
    final precise = parseUtcInstant('2026-11-26T08:30:00.123456Z');
    expect(precise.millisecond, 123);
    expect(precise.microsecond, 456);
    expect(
        appointmentWithOffset(DateTime.utc(2026, 11, 26, 8, 30, 0, 123, 456)),
        '2026-11-26T08:30:00.123456Z');
    expect(() => parseUtcInstant('2026-11-26T08:30:00.1234567Z'),
        throwsFormatException);
    expect(
        () => parseUtcInstant('2026-02-29T08:30:00Z'), throwsFormatException);
    expect(() => parseUtcInstant('2026-11-26T08:30:00'), throwsFormatException);
    expect(appointmentWithOffset(DateTime.utc(2026, 11, 26, 8, 30)),
        '2026-11-26T08:30:00.000Z');
  });
  test('health goes through UI service, service and facade', () async {
    final api = FakeApi();
    final controller = HealthController(HealthService(HealthFacade(api)));
    expect(await controller.isReady(), isTrue);
    expect(api.requested, 'GET /api/v1/health/ready');
  });
}

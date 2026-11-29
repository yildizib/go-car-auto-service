import 'dart:convert';
import 'dart:typed_data';

import 'package:crypto/crypto.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:go_electric_client/core/staff_auth.dart';
import 'package:go_electric_client/core/visit_media.dart';
import 'package:go_electric_client/facade/staff_auth_facade.dart';
import 'package:go_electric_client/facade/staff_auth_transport.dart';
import 'package:go_electric_client/facade/visit_media_facade.dart';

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
  final image = Uint8List.fromList([255, 216, 255, 1]);
  const key = '00000000-0000-4000-8000-000000000001';
  Map<String, Object?> dto() => {
        'id': '9223372036854775807',
        'version': '1',
        'visitId': '3',
        'assetId': '4',
        'mimeType': 'image/jpeg',
        'sizeBytes': 4,
        'sha256': sha256.convert(image).toString(),
        'createdAt': '2026-11-29T12:30:00.123456Z',
      };

  test('typed size and scoped visit are enforced', () {
    expect(VisitMedia.fromJson(dto(), '3').sizeBytes, 4);
    expect(() => VisitMedia.fromJson({...dto(), 'sizeBytes': '4'}, '3'),
        throwsFormatException);
    expect(() => VisitMedia.fromJson({...dto(), 'sizeBytes': 4.0}, '3'),
        throwsFormatException);
    expect(() => VisitMedia.fromJson(dto(), '5'), throwsFormatException);
    expect(() => imageMime(Uint8List(maxVisitMediaBytes + 1)),
        throwsFormatException);
  });

  test('upload is scoped, bounded and never automatically replayed', () async {
    final requests = <http.Request>[];
    final transport = StaffHttpTransport(Uri.parse('https://example.test'),
        client: MockClient((request) async {
      requests.add(request);
      return http.Response(jsonEncode(dto()), 201);
    }));
    final facade =
        VisitMediaFacade(StaffAuthFacade(transport, Store()), transport);
    final result = await facade.upload('1', '2', '3', image, key);
    expect(result.sizeBytes, 4);
    expect(requests, hasLength(1));
    expect(requests.single.url.path, '/api/v1/visits/3/media');
    expect(requests.single.headers['X-Tenant-Id'], '1');
    expect(requests.single.headers['X-Location-Id'], '2');
    expect(requests.single.headers['Idempotency-Key'], key);
    expect(requests.single.headers['content-type'], 'image/jpeg');
    expect(requests.single.bodyBytes, image);
    expect(requests.single.followRedirects, isFalse);
    await expectLater(
      transport.sendVisitMedia(
          method: 'POST',
          visitId: '3',
          bearer: 'token',
          tenantId: '1',
          locationId: '2',
          image: image,
          key: 'bad'),
      throwsArgumentError,
    );
    transport.close();
  });

  test('upload response digest mismatch is an unknown outcome', () async {
    var calls = 0;
    final transport = StaffHttpTransport(Uri.parse('https://example.test'),
        client: MockClient((request) async {
      calls++;
      return http.Response(jsonEncode({...dto(), 'sha256': '0' * 64}), 201);
    }));
    final facade =
        VisitMediaFacade(StaffAuthFacade(transport, Store()), transport);
    await expectLater(
        facade.upload('1', '2', '3', image, key), throwsFormatException);
    expect(calls, 1);
    transport.close();
  });

  test('GET content is authenticated binary and rejects mismatched type',
      () async {
    final transport = StaffHttpTransport(Uri.parse('https://example.test'),
        client: MockClient((request) async {
      expect(request.url.path, '/api/v1/visits/3/media/4/content');
      expect(request.headers['authorization'], startsWith('Bearer '));
      return http.Response.bytes(image, 200,
          headers: {'content-type': 'image/png'});
    }));
    await expectLater(
        transport.sendVisitMedia(
            method: 'GET',
            visitId: '3',
            linkId: '4',
            bearer: 'token',
            tenantId: '1',
            locationId: '2'),
        throwsA(isA<StaffProtocolException>()));
    transport.close();
  });

  test('gallery download checks content type, byte length and digest',
      () async {
    for (final failure in ['none', 'mime', 'length', 'digest']) {
      final requests = <http.Request>[];
      final transport = StaffHttpTransport(Uri.parse('https://example.test'),
          client: MockClient((request) async {
        requests.add(request);
        return http.Response.bytes(image, 200, headers: {
          'content-type': failure == 'mime' ? 'image/png' : 'image/jpeg'
        });
      }));
      final facade =
          VisitMediaFacade(StaffAuthFacade(transport, Store()), transport);
      final link = VisitMedia.fromJson({
        ...dto(),
        'sizeBytes': failure == 'length' ? 3 : image.length,
        'sha256':
            failure == 'digest' ? '0' * 64 : sha256.convert(image).toString(),
      }, '3');
      final response = facade.content('1', '2', '3', link);
      if (failure == 'none') {
        expect(await response, image);
      } else {
        await expectLater(
            response,
            throwsA(
                anyOf(isA<FormatException>(), isA<StaffProtocolException>())));
      }
      expect(requests.single.headers['authorization'], 'Bearer ${'A' * 43}');
      expect(requests.single.headers['X-Tenant-Id'], '1');
      expect(requests.single.headers['X-Location-Id'], '2');
      expect(requests.single.followRedirects, isFalse);
      transport.close();
    }
  });
}

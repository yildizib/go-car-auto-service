import 'dart:async';
import 'dart:convert';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:go_electric_client/core/api_contract.dart';
import 'package:go_electric_client/core/staff_auth.dart';
import 'package:go_electric_client/facade/staff_auth_facade.dart';
import 'package:go_electric_client/facade/staff_auth_transport.dart';
import 'package:go_electric_client/facade/staff_secure_store.dart';
import 'package:go_electric_client/service/staff_auth_service.dart';
import 'package:go_electric_client/ui_service/staff_auth_controller.dart';
import 'package:go_electric_client/ui/staff_auth_screen.dart';

class MemoryBackend implements StaffSecureBackend {
  String? item;
  int writes = 0;
  @override
  Future<String?> read(String key) async => item;
  @override
  Future<void> write(String key, String value) async {
    writes++;
    item = value;
  }

  @override
  Future<void> delete(String key) async {
    item = null;
  }
}

class FakeTransport implements StaffAuthTransport {
  bool network = false, expiredAccess = false, mustChange = true;
  int refreshCalls = 0;
  String? lastBearer;
  @override
  Future<Map<String, Object?>> send(String method, String path,
      {Map<String, Object?>? body, String? bearer}) async {
    if (network) throw const StaffNetworkException();
    lastBearer = bearer;
    if (path.endsWith('/current') && expiredAccess) {
      throw const ApiFailure(
          401,
          'Invalid session',
          '00000000-0000-4000-8000-000000000001',
          '/api/v1/staff/sessions/current');
    }
    if (path.endsWith('/refresh')) {
      refreshCalls++;
      await Future<void>.delayed(const Duration(milliseconds: 10));
      expiredAccess = false;
    }
    if (path.endsWith('/password')) mustChange = false;
    if (path.endsWith('/sign-out')) return {'signedOut': true};
    return {
      'userId': '9007199254740993',
      'mustChangePassword': mustChange,
      'accessToken': 'A' * 43,
      'refreshToken': 'B' * 43
    };
  }
}

class BarrierTransport implements StaffAuthTransport {
  BarrierTransport(this.blockedPath);
  final String blockedPath;
  final started = Completer<void>();
  final release = Completer<void>();
  String? signOutBearer;
  @override
  Future<Map<String, Object?>> send(String method, String path,
      {Map<String, Object?>? body, String? bearer}) async {
    if (path.endsWith(blockedPath)) {
      started.complete();
      await release.future;
    }
    if (path.endsWith('/sign-out')) {
      signOutBearer = bearer;
      return {'signedOut': true};
    }
    return {
      'userId': '1',
      'mustChangePassword': false,
      'accessToken': (path.endsWith('/refresh') || path.endsWith('/password'))
          ? 'C' * 43
          : 'A' * 43,
      'refreshToken': (path.endsWith('/refresh') || path.endsWith('/password'))
          ? 'D' * 43
          : 'B' * 43,
    };
  }
}

void main() {
  test('secure store stores one item and deletes malformed credentials',
      () async {
    final backend = MemoryBackend(),
        store = SecureStaffCredentialStore(backend);
    await store.replace(StaffCredentials('A' * 43, 'B' * 43));
    expect(backend.writes, 1);
    expect((await store.read())!.refreshToken, 'B' * 43);
    backend.item = 'bad json';
    await expectLater(store.read(), throwsFormatException);
    expect(backend.item, isNull);
  });
  test(
      'refresh uses only refresh token and coordinates concurrent access expiry',
      () async {
    final backend = MemoryBackend(),
        store = SecureStaffCredentialStore(backend),
        transport = FakeTransport();
    final facade = StaffAuthFacade(transport, store);
    await facade.signIn('user', 'password');
    transport.expiredAccess = true;
    final values = await Future.wait([facade.current(), facade.current()]);
    expect(values.every((v) => v!.mustChangePassword), isTrue);
    expect(transport.refreshCalls, 1);
    await facade.signOut();
    expect(await store.read(), isNull);
  });
  test('context refresh cannot restore credentials after sign out', () async {
    final backend = MemoryBackend();
    final store = SecureStaffCredentialStore(backend);
    await store.replace(StaffCredentials('A' * 43, 'B' * 43));
    final transport = BarrierTransport('/refresh');
    final facade = StaffAuthFacade(transport, store);
    final request = facade.authorized((token) async {
      throw const ApiFailure(
          401,
          'Unauthorized',
          '00000000-0000-4000-8000-000000000001',
          '/api/v1/staff/context/tenants');
    });
    final failure = expectLater(request, throwsFormatException);
    await transport.started.future;
    final logout = facade.signOut();
    transport.release.complete();
    await Future.wait([failure, logout]);
    expect(transport.signOutBearer, 'C' * 43);
    expect(await store.read(), isNull);
  });

  test('late unauthorized response reuses already refreshed credentials',
      () async {
    final backend = MemoryBackend();
    final store = SecureStaffCredentialStore(backend);
    await store.replace(StaffCredentials('A' * 43, 'B' * 43));
    final transport = BarrierTransport('/refresh');
    final facade = StaffAuthFacade(transport, store);
    final lateResponse = Completer<void>();
    final started = Completer<void>();
    final delayed = facade.authorized((token) async {
      if (token == 'A' * 43) {
        started.complete();
        await lateResponse.future;
        throw const ApiFailure(
            401,
            'Unauthorized',
            '00000000-0000-4000-8000-000000000001',
            '/api/v1/staff/context/tenants');
      }
      return token;
    });
    await started.future;
    final refresh = facade.refresh();
    await transport.started.future;
    transport.release.complete();
    await refresh;
    lateResponse.complete();
    expect(await delayed, 'C' * 43);
  });

  for (final operation in ['sign-in', 'password']) {
    test('$operation overlapping sign out cannot restore credentials',
        () async {
      final backend = MemoryBackend();
      final store = SecureStaffCredentialStore(backend);
      await store.replace(StaffCredentials('A' * 43, 'B' * 43));
      final transport = BarrierTransport('/$operation');
      final facade = StaffAuthFacade(transport, store);
      final pending = operation == 'sign-in'
          ? facade.signIn('user', 'password')
          : facade.changePassword('new password');
      await transport.started.future;
      final logout = facade.signOut();
      transport.release.complete();
      await pending;
      await logout;
      expect(
          transport.signOutBearer, (operation == 'password' ? 'C' : 'A') * 43);
      expect(await store.read(), isNull);
    });
  }

  testWidgets(
      'sign-in and password-change retain state across network failures',
      (tester) async {
    final backend = MemoryBackend(), transport = FakeTransport();
    final controller = StaffAuthController(StaffAuthService(
        StaffAuthFacade(transport, SecureStaffCredentialStore(backend))));
    await tester
        .pumpWidget(MaterialApp(home: StaffAuthScreen(controller: controller)));
    await tester.enterText(find.byType(TextField).first, 'user');
    await tester.enterText(find.byType(TextField).last, 'password');
    await tester.tap(find.text('Sign in'));
    await tester.pumpAndSettle();
    expect(find.text('Change temporary password'), findsOneWidget);
    transport.network = true;
    await tester.enterText(find.byType(TextField).last, 'new password');
    await tester.tap(find.text('Change password'));
    await tester.pumpAndSettle();
    expect(find.text('Network unavailable'), findsOneWidget);
    expect(find.text('Change temporary password'), findsOneWidget);
  });
  test('HTTP transport enforces origin and parses error envelope', () async {
    expect(() => StaffHttpTransport(Uri.parse('http://example.com')),
        throwsArgumentError);
    final client = MockClient((request) async {
      expect(request.headers['authorization'], 'Bearer token');
      expect(request.followRedirects, isFalse);
      return http.Response(
          jsonEncode({
            'statusCode': 401,
            'message': 'Unauthorized',
            'requestId': '00000000-0000-4000-8000-000000000001',
            'path': '/api/v1/staff/sessions/current'
          }),
          401);
    });
    final transport =
        StaffHttpTransport(Uri.parse('https://example.com'), client: client);
    await expectLater(
        transport.send('GET', '/api/v1/staff/sessions/current',
            bearer: 'token'),
        throwsA(isA<ApiFailure>()
            .having((x) => x.isUnauthorized, 'unauthorized', true)));
    await expectLater(
        transport.send('GET', '/api/v1/../secret', bearer: 'token'),
        throwsArgumentError);
    transport.close();
    final bad = StaffHttpTransport(Uri.parse('https://example.com'),
        client: MockClient((_) async => http.Response('', 400)));
    await expectLater(bad.send('POST', '/api/v1/staff/sessions/sign-in'),
        throwsA(isA<StaffProtocolException>()));
    bad.close();
  });
}

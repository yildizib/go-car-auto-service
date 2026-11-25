import 'dart:async';

import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:go_electric_client/core/platform_auth_contract.dart';
import 'package:go_electric_client/facade/platform_auth_facade.dart';
import 'package:go_electric_client/service/platform_auth_service.dart';
import 'package:go_electric_client/ui_service/platform_auth_controller.dart';
import 'package:go_electric_client/ui/platform_auth/platform_login.dart';
import 'package:go_electric_client/ui/app.dart';
import 'package:go_electric_client/ui_service/shell_controller.dart';
import 'package:go_electric_client/service/platform_session_service.dart';

class MemoryStore implements PlatformCredentialStore {
  PlatformCredentials? value;
  @override
  Future<PlatformCredentials?> read() async => value;
  @override
  Future<void> replace(PlatformCredentials credentials) async {
    value = credentials;
  }

  @override
  Future<void> clear() async {
    value = null;
  }
}

class TestTransport implements PlatformAuthTransport {
  bool deny = false;
  final calls = <String>[];
  @override
  Future<Map<String, Object?>> request(
    String method,
    String path, {
    Map<String, Object?>? body,
    String? bearer,
  }) async {
    calls.add('$method $path');
    if (deny) throw const PlatformAuthFailure(401);
    if (path.endsWith('/challenge')) return {'challenge': 'a' * 43};
    if (path.endsWith('/verify') || path.endsWith('/refresh')) {
      return {'accessToken': 'b' * 43, 'refreshToken': 'c' * 43};
    }
    if (path.endsWith('/me')) return {'loginName': 'platform'};
    return {'status': 'ok'};
  }
}

class BlockingTransport extends TestTransport {
  BlockingTransport(this.blockedOperation);
  final String blockedOperation;
  final entered = Completer<void>();
  final release = Completer<void>();
  String? revoked;

  @override
  Future<Map<String, Object?>> request(String method, String path,
      {Map<String, Object?>? body, String? bearer}) async {
    if (path.endsWith('/$blockedOperation')) {
      entered.complete();
      await release.future;
    }
    if (path.endsWith('/sign-out')) revoked = bearer;
    return super.request(method, path, body: body, bearer: bearer);
  }
}

void main() {
  for (final entry in {'tr': 'Devam et', 'es': 'Continuar'}.entries) {
    testWidgets('platform app resolves ${entry.key} locale', (tester) async {
      tester.binding.platformDispatcher.localesTestValue = [Locale(entry.key)];
      addTearDown(tester.binding.platformDispatcher.clearLocalesTestValue);
      final facade = PlatformAuthFacade(TestTransport(), MemoryStore());
      final shell = ShellController.platform(PlatformSessionService(facade));
      await shell.load();
      final auth = PlatformAuthController(PlatformAuthService(facade));
      await tester
          .pumpWidget(FoundationApp(controller: shell, platformAuth: auth));
      await tester.pumpAndSettle();
      expect(find.text(entry.value), findsOneWidget);
    });
  }

  for (final operation in ['verify', 'refresh']) {
    test('sign out fences in-flight $operation and revokes issued session',
        () async {
      final transport = BlockingTransport(operation);
      final store = MemoryStore();
      final facade = PlatformAuthFacade(transport, store);
      if (operation == 'verify') {
        await facade.begin('platform', 'password');
      } else {
        store.value = PlatformCredentials('d' * 43, 'e' * 43);
      }
      final pending =
          operation == 'verify' ? facade.verify('123456') : facade.refresh();
      await transport.entered.future;
      final signingOut = facade.signOut();
      expect(await facade.activePlatformContext(), isNull);
      await expectLater(facade.refresh(), throwsA(isA<PlatformAuthFailure>()));
      transport.release.complete();
      await pending;
      await signingOut;
      expect(transport.revoked, 'b' * 43);
      expect(store.value, isNull);
      expect(await facade.activePlatformContext(), isNull);
    });
  }

  test(
    'platform credentials stay separate and revoked access clears session',
    () async {
      final transport = TestTransport();
      final facade = PlatformAuthFacade(transport, MemoryStore());
      expect(await facade.activePlatformContext(), isNull);
      await facade.begin('platform', 'password');
      await facade.verify('123456');
      expect((await facade.activePlatformContext())!.identity, 'platform');
      transport.deny = true;
      expect(await facade.activePlatformContext(), isNull);
      transport.deny = false;
      expect(await facade.activePlatformContext(), isNull);
    },
  );
  testWidgets('platform login, challenge and retry states', (tester) async {
    final api = TestTransport();
    final controller = PlatformAuthController(
      PlatformAuthService(PlatformAuthFacade(api, MemoryStore())),
    );
    await tester.pumpWidget(
      MaterialApp(home: PlatformLogin(controller: controller)),
    );
    await tester.enterText(find.byType(TextField).first, 'platform');
    await tester.enterText(find.byType(TextField).last, 'password');
    await tester.tap(find.text('Continue'));
    await tester.pumpAndSettle();
    expect(find.text('Authentication code'), findsOneWidget);
    api.deny = true;
    await tester.enterText(find.byType(TextField), '000000');
    await tester.tap(find.text('Verify'));
    await tester.pumpAndSettle();
    expect(
      find.text('The code was invalid or the challenge expired.'),
      findsOneWidget,
    );
    await tester.tap(find.text('Try again'));
    await tester.pumpAndSettle();
    expect(find.text('Login'), findsOneWidget);
  });
}

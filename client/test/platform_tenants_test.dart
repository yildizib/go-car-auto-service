import 'dart:async';
import 'dart:convert';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:material_ui/material_ui.dart';
import 'package:go_electric_client/core/platform_auth_contract.dart';
import 'package:go_electric_client/facade/platform_auth_facade.dart';
import 'package:go_electric_client/facade/platform_auth_transport.dart';
import 'package:go_electric_client/facade/platform_tenants_facade.dart';
import 'package:go_electric_client/service/platform_tenants_service.dart';
import 'package:go_electric_client/ui_service/platform_tenants_controller.dart';
import 'package:go_electric_client/ui/platform_auth/platform_tenants_screen.dart';

class Store implements PlatformCredentialStore {
  PlatformCredentials? credentials = PlatformCredentials('a' * 43, 'b' * 43);
  @override
  Future<void> clear() async => credentials = null;
  @override
  Future<PlatformCredentials?> read() async => credentials;
  @override
  Future<void> replace(PlatformCredentials value) async => credentials = value;
}

class Transport implements PlatformAuthTransport {
  int? failure;
  bool fullPage = false;
  final calls = <String>[];
  @override
  Future<Map<String, Object?>> request(String method, String path,
      {Map<String, Object?>? body, String? bearer}) async {
    calls.add('$method $path $bearer');
    if (failure != null) throw PlatformAuthFailure(failure!);
    if (path.endsWith('/auth/me')) return {'loginName': 'platform'};
    final tenant = {
      'id': '1',
      'name': 'Garage',
      'status': 'active',
      'defaultLocale': 'en'
    };
    if (method == 'POST') {
      return {'tenant': tenant, 'temporaryPassword': 'secret'};
    }
    if (path.endsWith('/1')) return tenant;
    return {
      'items': fullPage && path.endsWith('offset=0')
          ? List.generate(25,
              (i) => {...tenant, 'id': '${i + 1}', 'name': 'Garage ${i + 1}'})
          : [tenant]
    };
  }
}

class DelayedTransport extends Transport {
  final entered = Completer<void>();
  final release = Completer<void>();
  @override
  Future<Map<String, Object?>> request(String method, String path,
      {Map<String, Object?>? body, String? bearer}) async {
    if (method == 'POST' && path.endsWith('/tenants')) {
      entered.complete();
      await release.future;
    }
    return super.request(method, path, body: body, bearer: bearer);
  }
}

class RefreshTransport extends Transport {
  bool expired = true;
  @override
  Future<Map<String, Object?>> request(String method, String path,
      {Map<String, Object?>? body, String? bearer}) async {
    if (path.endsWith('/auth/me') && expired) {
      expired = false;
      throw const PlatformAuthFailure(401);
    }
    if (path.endsWith('/auth/refresh')) {
      calls.add('$method $path');
      return {'accessToken': 'c' * 43, 'refreshToken': 'd' * 43};
    }
    return super.request(method, path, body: body, bearer: bearer);
  }
}

void main() {
  test('list, detail and one-time handoff use platform session', () async {
    final transport = Transport();
    final controller = PlatformTenantsController(
        PlatformTenantsService(
            PlatformTenantsFacade(PlatformAuthFacade(transport, Store()))),
        onSessionExpired: () async {});
    await controller.load();
    expect(controller.items.single.name, 'Garage');
    await controller.detail('1');
    expect(controller.selected!.id, '1');
    await controller.create({'name': 'Garage'});
    expect(controller.temporaryPassword, 'secret');
    await controller.create({'name': 'second'});
    expect(
        transport.calls
            .where((call) => call.startsWith('POST /api/v1/platform/tenants'))
            .length,
        1);
    controller.acknowledge();
    expect(controller.temporaryPassword, isNull);
    expect(transport.calls.every((call) => call.endsWith('a' * 43)), isTrue);
  });
  test('real transport allows only bounded platform directory operations',
      () async {
    final requests = <http.Request>[];
    final transport =
        PlatformHttpTransport(Uri.parse('https://example.invalid'),
            client: MockClient((request) async {
      requests.add(request);
      return http.Response(jsonEncode({'items': []}), 200);
    }));
    await transport.request(
        'GET', '/api/v1/platform/tenants?limit=25&offset=25',
        bearer: 'token');
    expect(requests.single.url.query, 'limit=25&offset=25');
    expect(requests.single.headers['authorization'], 'Bearer token');
    for (final path in [
      '/api/v1/platform/tenants?limit=25&offset=1000025',
      '/api/v1/platform/tenants?limit=25&offset=1',
      '/api/v1/platform/tenants?limit=100&offset=0',
      '/api/v1/platform/tenants/1/other',
    ]) {
      await expectLater(transport.request('GET', path), throwsArgumentError);
    }
    transport.close();
  });
  test('late create after context clear never exposes credentials', () async {
    final transport = DelayedTransport();
    final controller = PlatformTenantsController(
        PlatformTenantsService(
            PlatformTenantsFacade(PlatformAuthFacade(transport, Store()))),
        onSessionExpired: () async {});
    final pending = controller.create({});
    await transport.entered.future;
    controller.clear();
    transport.release.complete();
    await pending;
    expect(controller.temporaryPassword, isNull);
    expect(controller.selected, isNull);
  });
  test('refresh precedes mutation and a late result after sign out is fenced',
      () async {
    final refresh = RefreshTransport();
    final auth = PlatformAuthFacade(refresh, Store());
    await PlatformTenantsFacade(auth).create({});
    expect(
        refresh.calls
            .any((call) => call == 'POST /api/v1/platform/auth/refresh'),
        isTrue);
    expect(refresh.calls.last, endsWith('c' * 43));

    final delayed = DelayedTransport();
    final signingAuth = PlatformAuthFacade(delayed, Store());
    final pending = PlatformTenantsFacade(signingAuth).create({});
    await delayed.entered.future;
    await signingAuth.signOut();
    delayed.release.complete();
    await expectLater(pending, throwsA(isA<PlatformAuthFailure>()));
    expect(
        delayed.calls
            .where((call) => call.startsWith('POST /api/v1/platform/tenants'))
            .length,
        1);
  });
  test('revoked session clears handoff and triggers expiry callback', () async {
    final transport = Transport();
    var expired = false;
    final controller = PlatformTenantsController(
        PlatformTenantsService(
            PlatformTenantsFacade(PlatformAuthFacade(transport, Store()))),
        onSessionExpired: () async {
      expired = true;
    });
    await controller.create({});
    transport.failure = 401;
    await controller.load();
    expect(expired, isTrue);
    expect(controller.temporaryPassword, isNull);
    expect(controller.selected, isNull);
  });
  testWidgets('provisioning displays credential until handoff is acknowledged',
      (tester) async {
    final transport = Transport();
    final controller = PlatformTenantsController(
        PlatformTenantsService(
            PlatformTenantsFacade(PlatformAuthFacade(transport, Store()))),
        onSessionExpired: () async {});
    await tester.pumpWidget(MaterialApp(
        home: Scaffold(body: PlatformTenantsScreen(controller: controller))));
    await tester.pumpAndSettle();
    await tester.ensureVisible(find.text('Provision'));
    await tester.tap(find.text('Provision'));
    await tester.pumpAndSettle();
    expect(find.text('secret'), findsOneWidget);
    await tester.ensureVisible(find.text('Handoff complete'));
    await tester.tap(find.text('Handoff complete'));
    await tester.pumpAndSettle();
    expect(find.text('secret'), findsNothing);
  });
  testWidgets('leaving screen clears form and one-time credential',
      (tester) async {
    final transport = Transport();
    final controller = PlatformTenantsController(
        PlatformTenantsService(
            PlatformTenantsFacade(PlatformAuthFacade(transport, Store()))),
        onSessionExpired: () async {});
    await tester.pumpWidget(MaterialApp(
        home: Scaffold(body: PlatformTenantsScreen(controller: controller))));
    await tester.pumpAndSettle();
    await tester.enterText(find.byType(TextField).first, 'private draft');
    await controller.create({});
    await tester.pumpAndSettle();
    expect(controller.temporaryPassword, 'secret');
    await tester.pumpWidget(const MaterialApp(home: Scaffold()));
    expect(controller.temporaryPassword, isNull);
    expect(controller.selected, isNull);
    await tester.pumpWidget(MaterialApp(
        home: Scaffold(body: PlatformTenantsScreen(controller: controller))));
    await tester.pumpAndSettle();
    expect(find.text('private draft'), findsNothing);
    expect(find.text('secret'), findsNothing);
  });
  testWidgets('directory previous and next use bounded pages', (tester) async {
    final transport = Transport()..fullPage = true;
    final controller = PlatformTenantsController(
        PlatformTenantsService(
            PlatformTenantsFacade(PlatformAuthFacade(transport, Store()))),
        onSessionExpired: () async {});
    await tester.pumpWidget(MaterialApp(
        home: Scaffold(body: PlatformTenantsScreen(controller: controller))));
    await tester.pumpAndSettle();
    expect(find.text('Page 1'), findsOneWidget);
    await tester.tap(find.text('Next'));
    await tester.pumpAndSettle();
    expect(find.text('Page 2'), findsOneWidget);
    expect(transport.calls.any((call) => call.contains('offset=25')), isTrue);
    await tester.tap(find.text('Previous'));
    await tester.pumpAndSettle();
    expect(find.text('Page 1'), findsOneWidget);
  });
  testWidgets('covering route clears form and handoff', (tester) async {
    final controller = PlatformTenantsController(
        PlatformTenantsService(
            PlatformTenantsFacade(PlatformAuthFacade(Transport(), Store()))),
        onSessionExpired: () async {});
    final navigator = GlobalKey<NavigatorState>();
    await tester.pumpWidget(MaterialApp(
      navigatorKey: navigator,
      navigatorObservers: [platformTenantsRouteObserver],
      home: Scaffold(body: PlatformTenantsScreen(controller: controller)),
    ));
    await tester.pumpAndSettle();
    await tester.enterText(find.byType(TextField).first, 'private draft');
    await controller.create({});
    await tester.pumpAndSettle();
    expect(controller.temporaryPassword, 'secret');
    navigator.currentState!.push(MaterialPageRoute<void>(
        builder: (_) => const Scaffold(body: Text('Other'))));
    await tester.pumpAndSettle();
    expect(controller.temporaryPassword, isNull);
    navigator.currentState!.pop();
    await tester.pumpAndSettle();
    expect(find.text('private draft'), findsNothing);
    expect(find.text('secret'), findsNothing);
  });
}

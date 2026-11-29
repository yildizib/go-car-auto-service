import 'dart:async';
import 'dart:convert';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:material_ui/material_ui.dart';
import 'package:go_electric_client/core/platform_auth_contract.dart';
import 'package:go_electric_client/facade/platform_auth_facade.dart';
import 'package:go_electric_client/facade/platform_auth_transport.dart';
import 'package:go_electric_client/facade/platform_support_facade.dart';
import 'package:go_electric_client/facade/platform_tenants_facade.dart';
import 'package:go_electric_client/service/platform_support_service.dart';
import 'package:go_electric_client/ui_service/platform_support_controller.dart';
import 'package:go_electric_client/ui/platform_auth/platform_support_screen.dart';
import 'package:go_electric_client/ui/platform_auth/platform_tenants_screen.dart';

class Store implements PlatformCredentialStore {
  PlatformCredentials? value = PlatformCredentials('a' * 43, 'b' * 43);
  @override
  Future<PlatformCredentials?> read() async => value;
  @override
  Future<void> clear() async {
    value = null;
  }

  @override
  Future<void> replace(PlatformCredentials credentials) async {
    value = credentials;
  }
}

class FakeTransport implements PlatformAuthTransport {
  int? failure;
  int? summaryFailure;
  final calls = <String>[];
  Completer<void>? summaryWait;
  Completer<void>? tenantsWait;
  Completer<void>? openWait;
  Map<String, Object?> get session => {
        'id': '2',
        'tenantId': '1',
        'reason': 'Investigation',
        'createdAt': DateTime.now()
            .toUtc()
            .subtract(const Duration(minutes: 1))
            .toIso8601String(),
        'expiresAt': DateTime.now()
            .toUtc()
            .add(const Duration(minutes: 10))
            .toIso8601String(),
        'endedAt': null,
      };
  @override
  Future<Map<String, Object?>> request(String method, String path,
      {Map<String, Object?>? body, String? bearer}) async {
    calls.add('$method $path');
    if (failure != null) throw PlatformAuthFailure(failure!);
    if (path.endsWith('/auth/me')) return {'loginName': 'admin'};
    if (path.endsWith('/summary')) {
      if (summaryFailure != null) throw PlatformAuthFailure(summaryFailure!);
      if (summaryWait != null) await summaryWait!.future;
      return {
        'id': '1',
        'name': 'Garage',
        'status': 'active',
        'defaultLocale': 'en'
      };
    }
    if (path.endsWith('/end')) {
      return {...session, 'endedAt': DateTime.now().toUtc().toIso8601String()};
    }
    if (method == 'POST') {
      if (openWait != null) await openWait!.future;
      return session;
    }
    if (path.contains('/tenants?')) {
      if (tenantsWait != null) await tenantsWait!.future;
      return {
        'items': [
          {
            'id': '1',
            'name': 'Garage',
            'status': 'active',
            'defaultLocale': 'en'
          }
        ]
      };
    }
    return {
      'items': [session]
    };
  }
}

PlatformSupportController controller(FakeTransport transport,
    {Future<void> Function()? expired}) {
  final auth = PlatformAuthFacade(transport, Store());
  return PlatformSupportController(
      PlatformSupportService(
          PlatformSupportFacade(auth, PlatformTenantsFacade(auth))),
      onSessionExpired: expired ?? () async {});
}

void main() {
  test('list, open, audited summary and end use platform bearer with no retry',
      () async {
    final transport = FakeTransport();
    final c = controller(transport);
    await c.loadTenants();
    c.chooseTenant('1');
    await c.load();
    expect(c.sessions.single.tenantId, '1');
    await c.open('Investigation', 30);
    expect(c.selected!.id, '2');
    await c.readSummary();
    expect(c.summary!.name, 'Garage');
    expect(transport.calls.where((x) => x.endsWith('/summary')), hasLength(1));
    await c.end();
    expect(c.selected!.ended, isTrue);
    expect(c.summary, isNull);
    c.dispose();
  });
  test('changing tenant fences a late audited read and denial clears context',
      () async {
    final transport = FakeTransport()..summaryWait = Completer<void>();
    final c = controller(transport);
    c.chooseTenant('1');
    await c.open('Investigation', 30);
    final pending = c.readSummary();
    await Future<void>.delayed(Duration.zero);
    c.chooseTenant('3');
    transport.summaryWait!.complete();
    await pending;
    expect(c.summary, isNull);
    c.chooseTenant('1');
    await c.open('Investigation', 30);
    transport.failure = 403;
    await c.readSummary();
    expect(c.summary, isNull);
    expect(c.error, contains('unavailable'));
    c.dispose();
  });
  test('expired session never sends a summary read', () async {
    final transport = FakeTransport();
    final c = controller(transport);
    final now = DateTime.now().toUtc();
    c.chooseSession(SupportSession(
        '2',
        '1',
        'Reason',
        now.subtract(const Duration(minutes: 2)),
        now.subtract(const Duration(minutes: 1)),
        null));
    await c.readSummary();
    expect(c.error, contains('expired'));
    expect(transport.calls.where((call) => call.endsWith('/summary')), isEmpty);
    c.dispose();
  });
  test('503 clears a previous summary without replaying the audited read',
      () async {
    final transport = FakeTransport();
    final c = controller(transport);
    c.chooseTenant('1');
    await c.open('Investigation', 30);
    await c.readSummary();
    expect(c.summary, isNotNull);
    transport.summaryFailure = 503;
    await c.readSummary();
    expect(c.summary, isNull);
    expect(c.error, contains('unavailable'));
    expect(transport.calls.where((call) => call.endsWith('/summary')),
        hasLength(2));
    c.dispose();
  });
  test('disposing controller fences an in-flight response and notifications',
      () async {
    final transport = FakeTransport()..summaryWait = Completer<void>();
    final c = controller(transport);
    c.chooseTenant('1');
    await c.open('Investigation', 30);
    final pending = c.readSummary();
    await Future<void>.delayed(Duration.zero);
    c.dispose();
    transport.summaryWait!.complete();
    await pending;
    expect(c.summary, isNull);
  });
  test('real transport permits only support lifecycle and summary operations',
      () async {
    final calls = <http.Request>[];
    final transport = PlatformHttpTransport(
        Uri.parse('https://example.invalid'), client: MockClient((r) async {
      calls.add(r);
      return http.Response(jsonEncode({'items': []}), 200);
    }));
    await transport.request('GET',
        '/api/v1/platform/support-sessions?limit=25&offset=25&tenantId=1',
        bearer: 'test');
    expect(calls.single.headers['authorization'], 'Bearer test');
    for (final path in [
      '/api/v1/platform/support-sessions?limit=25&offset=1',
      '/api/v1/platform/support-sessions/1/write',
      '/api/v1/platform/support-sessions/1/summary?tenantId=2'
    ]) {
      await expectLater(transport.request('GET', path), throwsArgumentError);
    }
    await expectLater(
        transport.request(
            'POST', '/api/v1/platform/support-sessions/1/summary'),
        throwsArgumentError);
    transport.close();
  });
  testWidgets('support screen creates, reads and confirms end', (tester) async {
    final transport = FakeTransport();
    final c = controller(transport);
    await tester.pumpWidget(MaterialApp(
        navigatorObservers: [platformTenantsRouteObserver],
        home: PlatformSupportScreen(controller: c)));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Garage').first);
    await tester.pumpAndSettle();
    await tester.enterText(find.byType(TextField), 'Investigation');
    await tester.ensureVisible(find.text('15 minutes'));
    await tester.tap(find.text('15 minutes'));
    await tester.pumpAndSettle();
    expect(c.tenantId, '1');
    expect(find.widgetWithText(ChoiceChip, '15 minutes'), findsOneWidget);
    expect(
        tester
            .widget<ChoiceChip>(find.widgetWithText(ChoiceChip, '15 minutes'))
            .selected,
        isTrue);
    await tester.ensureVisible(find.text('Start support session'));
    await tester.tap(find.text('Start support session'));
    await tester.pumpAndSettle();
    expect(c.selected, isNotNull);
    await tester.scrollUntilVisible(find.text('Read audited summary'), 250,
        scrollable: find.byType(Scrollable).first);
    await tester.tap(find.text('Read audited summary'));
    await tester.pumpAndSettle();
    await tester.scrollUntilVisible(find.text('Audited tenant summary'), 150,
        scrollable: find.byType(Scrollable).first);
    expect(find.text('Audited tenant summary'), findsOneWidget);
    await tester.scrollUntilVisible(find.text('End support session'), -150,
        scrollable: find.byType(Scrollable).first);
    await tester.tap(find.text('End support session'));
    await tester.pumpAndSettle();
    expect(find.text('End support session 2?'), findsOneWidget);
    final selected = c.selected!;
    c.chooseTenant('1');
    c.chooseSession(selected);
    await tester.pump();
    expect(find.text('End support session 2?'), findsNothing);
    await tester.tap(find.text('End support session'));
    await tester.pumpAndSettle();
    await tester.scrollUntilVisible(find.text('End session'), 100,
        scrollable: find.byType(Scrollable).first);
    await tester.tap(find.text('End session'));
    await tester.pumpAndSettle();
    expect(
        transport.calls.where((call) => call.endsWith('/2/end')), hasLength(1));
    expect(find.text('Audited tenant summary'), findsNothing);
    await tester.pumpWidget(const MaterialApp(home: Scaffold()));
    c.dispose();
  });
  testWidgets('covered initial load is fenced and reloads only after return',
      (tester) async {
    final transport = FakeTransport()..tenantsWait = Completer<void>();
    final c = controller(transport);
    final nav = GlobalKey<NavigatorState>();
    await tester.pumpWidget(MaterialApp(
        navigatorKey: nav,
        navigatorObservers: [platformTenantsRouteObserver],
        home: PlatformSupportScreen(controller: c)));
    await tester.pump();
    nav.currentState!.push(MaterialPageRoute<void>(
        builder: (_) => const Scaffold(body: Text('Cover'))));
    await tester.pumpAndSettle();
    transport.tenantsWait!.complete();
    await tester.pump();
    expect(
        transport.calls.where((x) => x.contains('support-sessions?')), isEmpty);
    nav.currentState!.pop();
    await tester.pumpAndSettle();
    expect(transport.calls.where((x) => x.contains('support-sessions?')),
        hasLength(1));
    await tester.pumpWidget(const MaterialApp(home: Scaffold()));
    c.dispose();
  });
  testWidgets('disposed screen fences directory and open callbacks',
      (tester) async {
    final transport = FakeTransport()..tenantsWait = Completer<void>();
    final c = controller(transport);
    await tester
        .pumpWidget(MaterialApp(home: PlatformSupportScreen(controller: c)));
    await tester.pump();
    await tester.pumpWidget(const MaterialApp(home: Scaffold()));
    transport.tenantsWait!.complete();
    await tester.pump();
    expect(
        transport.calls.where((x) => x.contains('support-sessions?')), isEmpty);
    c.dispose();

    final second = FakeTransport()..openWait = Completer<void>();
    final c2 = controller(second);
    await tester
        .pumpWidget(MaterialApp(home: PlatformSupportScreen(controller: c2)));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Garage').first);
    await tester.pumpAndSettle();
    await tester.enterText(find.byType(TextField), 'Investigation');
    await tester.tap(find.text('Start support session'));
    await tester.pump();
    await tester.pumpWidget(const MaterialApp(home: Scaffold()));
    second.openWait!.complete();
    await tester.pump();
    expect(tester.takeException(), isNull);
    c2.dispose();
  });
  testWidgets(
      'cleared session during directory load prevents session list request',
      (tester) async {
    final transport = FakeTransport()..tenantsWait = Completer<void>();
    final c = controller(transport);
    await tester
        .pumpWidget(MaterialApp(home: PlatformSupportScreen(controller: c)));
    await tester.pump();
    c.clear();
    transport.tenantsWait!.complete();
    await tester.pump();
    expect(
        transport.calls.where((x) => x.contains('support-sessions?')), isEmpty);
    await tester.pumpWidget(const MaterialApp(home: Scaffold()));
    c.dispose();
  });
}

import 'dart:async';

import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:go_electric_client/core/api_contract.dart';
import 'package:go_electric_client/core/context.dart';
import 'package:go_electric_client/core/staff_auth.dart';
import 'package:go_electric_client/facade/session_facade.dart';
import 'package:go_electric_client/facade/staff_auth_facade.dart';
import 'package:go_electric_client/facade/staff_context_facade.dart';
import 'package:go_electric_client/service/session_service.dart';
import 'package:go_electric_client/service/staff_auth_service.dart';
import 'package:go_electric_client/service/staff_context_service.dart';
import 'package:go_electric_client/ui/app.dart';
import 'package:go_electric_client/ui_service/shell_controller.dart';
import 'package:go_electric_client/ui_service/staff_auth_controller.dart';
import 'package:go_electric_client/ui_service/staff_context_controller.dart';

class MemoryCredentials implements StaffCredentialStore {
  StaffCredentials? value;
  @override
  Future<StaffCredentials?> read() async => value;
  @override
  Future<void> replace(StaffCredentials credentials) async {
    value = credentials;
  }

  @override
  Future<void> clear() async {
    value = null;
  }
}

class NoSession implements SessionFacade {
  @override
  Future<ActiveContext?> activeContext() async => null;
}

class ContextTransport implements StaffAuthTransport {
  bool allowed = true;
  bool single = false;
  int selections = 0;
  Completer<void>? selectionBarrier;
  @override
  Future<Map<String, Object?>> send(String method, String path,
      {Map<String, Object?>? body, String? bearer}) async {
    if (path.endsWith('/sign-in')) {
      return {
        'userId': '1',
        'mustChangePassword': false,
        'accessToken': 'A' * 43,
        'refreshToken': 'B' * 43
      };
    }
    if (path.endsWith('/sign-out')) return {'signedOut': true};
    if (path.endsWith('/tenants')) {
      return {
        'items': [
          {'id': '1', 'name': 'Garage'},
          if (!single) {'id': '2', 'name': 'Other'}
        ]
      };
    }
    if (path.endsWith('/locations')) {
      return {
        'items': [
          {'id': '3', 'name': 'North'},
          if (!single) {'id': '4', 'name': 'South'}
        ]
      };
    }
    if (path.endsWith('/selection')) {
      selections++;
      if (selectionBarrier != null) await selectionBarrier!.future;
      if (!allowed) {
        throw const ApiFailure(
            403,
            'Selection unavailable',
            '00000000-0000-4000-8000-000000000001',
            '/api/v1/staff/context/selection');
      }
      return {
        'tenant': {'id': body!['tenantId'], 'name': 'Garage'},
        'location': {'id': body['locationId'], 'name': 'North'}
      };
    }
    throw StateError('Unexpected route');
  }
}

void main() {
  testWidgets('chooses tenant and location, then clears a revoked selection',
      (tester) async {
    final transport = ContextTransport(), store = MemoryCredentials();
    final facade = StaffAuthFacade(transport, store);
    final auth = StaffAuthController(StaffAuthService(facade));
    final context = StaffContextController(
        StaffContextService(StaffContextFacade(facade, transport)));
    final shell = ShellController.service(SessionService(NoSession()));
    await shell.load();
    await tester.pumpWidget(FoundationApp(
        controller: shell, staffAuth: auth, staffContext: context));
    await tester.enterText(find.byType(TextField).first, 'user');
    await tester.enterText(find.byType(TextField).last, 'password123');
    await tester.tap(find.text('Sign in'));
    await tester.pumpAndSettle();
    expect(find.text('Choose tenant'), findsOneWidget);
    await tester.tap(find.text('Garage'));
    await tester.pumpAndSettle();
    expect(find.text('Choose location'), findsOneWidget);
    await tester.tap(find.text('North'));
    await tester.pumpAndSettle();
    expect(find.text('Tenant: Garage'), findsOneWidget);
    expect(find.text('Location: North'), findsOneWidget);
    expect(shell.hasSession, isTrue);
    transport.allowed = false;
    await context.revalidate();
    await tester.pumpAndSettle();
    expect(shell.hasSession, isFalse);
    expect(find.text('Selection no longer available'), findsOneWidget);
    expect(find.text('Location: North'), findsNothing);
  });
  testWidgets('revocation on a protected route offers context recovery',
      (tester) async {
    final transport = ContextTransport()..single = true;
    final facade = StaffAuthFacade(transport, MemoryCredentials());
    final auth = StaffAuthController(StaffAuthService(facade));
    final context = StaffContextController(
        StaffContextService(StaffContextFacade(facade, transport)));
    final shell = ShellController.service(SessionService(NoSession()));
    await shell.load();
    await tester.pumpWidget(FoundationApp(
        controller: shell, staffAuth: auth, staffContext: context));
    await auth.signIn('user', 'password');
    await tester.pumpAndSettle();
    expect(shell.hasSession, isTrue);
    tester.state<NavigatorState>(find.byType(Navigator)).pushNamed('/intake');
    await tester.pumpAndSettle();
    expect(find.text('Intake'), findsWidgets);
    transport.allowed = false;
    tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.resumed);
    await tester.pumpAndSettle();
    expect(shell.hasSession, isFalse);
    expect(find.text('Selection no longer available'), findsOneWidget);
    expect(find.byTooltip('Sign out'), findsOneWidget);
  });

  testWidgets('protected entry revalidates before showing workflow and header',
      (tester) async {
    final transport = ContextTransport()..single = true;
    final facade = StaffAuthFacade(transport, MemoryCredentials());
    final auth = StaffAuthController(StaffAuthService(facade));
    final context = StaffContextController(
        StaffContextService(StaffContextFacade(facade, transport)));
    final shell = ShellController.service(SessionService(NoSession()));
    await shell.load();
    await tester.pumpWidget(FoundationApp(
        controller: shell, staffAuth: auth, staffContext: context));
    await auth.signIn('user', 'password');
    await tester.pumpAndSettle();
    expect(transport.selections, 1);
    transport.selectionBarrier = Completer<void>();
    tester.state<NavigatorState>(find.byType(Navigator)).pushNamed('/intake');
    await tester.pump();
    await tester.pump();
    expect(transport.selections, 2);
    expect(find.text('This workflow is not available yet.'), findsNothing);
    transport.selectionBarrier!.complete();
    await tester.pumpAndSettle();
    expect(find.text('This workflow is not available yet.'), findsOneWidget);
    expect(find.text('Tenant: Garage'), findsOneWidget);
    expect(find.text('Location: North'), findsOneWidget);
    tester.state<NavigatorState>(find.byType(Navigator)).pop();
    await tester.pumpAndSettle();
    transport
      ..selectionBarrier = null
      ..allowed = false;
    tester.state<NavigatorState>(find.byType(Navigator)).pushNamed('/intake');
    await tester.pumpAndSettle();
    expect(transport.selections, 3);
    expect(find.text('This workflow is not available yet.'), findsNothing);
    expect(find.text('Selection no longer available'), findsOneWidget);
    expect(find.text('Location: North'), findsNothing);
  });

  test('single available tenant and location are selected automatically',
      () async {
    final transport = ContextTransport()..single = true,
        store = MemoryCredentials();
    final facade = StaffAuthFacade(transport, store);
    await facade.signIn('user', 'password');
    final controller = StaffContextController(
        StaffContextService(StaffContextFacade(facade, transport)));
    await controller.start();
    expect(controller.state, StaffContextView.ready);
    expect(controller.selection!.location.name, 'North');
    controller.dispose();
  });
}

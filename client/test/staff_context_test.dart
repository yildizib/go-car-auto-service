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
import 'package:go_electric_client/service/template_service.dart';
import 'package:go_electric_client/service/audit_service.dart';
import 'package:go_electric_client/ui/app.dart';
import 'package:go_electric_client/ui_service/shell_controller.dart';
import 'package:go_electric_client/ui_service/staff_auth_controller.dart';
import 'package:go_electric_client/ui_service/staff_context_controller.dart';
import 'package:go_electric_client/ui_service/template_controller.dart';
import 'package:go_electric_client/ui_service/audit_controller.dart';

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
        'tenant': {
          'id': body!['tenantId'],
          'name': body['tenantId'] == '1' ? 'Garage' : 'Other'
        },
        'location': {
          'id': body['locationId'],
          'name': body['locationId'] == '3' ? 'North' : 'South'
        }
      };
    }
    throw StateError('Unexpected route');
  }
}

class TemplateRequests implements TemplateService {
  Completer<void>? northBarrier;
  @override
  Future<Map<String, Object?>> request(
      String method, String path, String tenant, String location,
      [Map<String, Object?>? body]) async {
    if (location == '3' && northBarrier != null) await northBarrier!.future;
    if (path.startsWith('?')) {
      return {
        'items': [
          {
            'id': '1',
            'version': '1',
            'code': location == '3' ? 'NORTH DATA' : 'SOUTH DATA'
          }
        ]
      };
    }
    if (path.contains('/revisions?')) {
      return {
        'items': [
          {
            'id': '2',
            'titleEn': 'North service',
            'revisionNo': 1,
            'status': 'draft'
          }
        ]
      };
    }
    if (path == '/revisions/2') {
      return {
        'revision': {
          'id': '2',
          'version': '1',
          'titleTr': 'Kuzey',
          'titleEn': 'North service',
          'titleEs': 'Norte',
          'revisionNo': 1,
          'status': 'draft',
          'suggestAtKm': null
        },
        'items': [
          {'labelTr': 'Fren', 'labelEn': 'Brake', 'labelEs': 'Freno'}
        ],
        'publishedAt': null,
      };
    }
    throw StateError('Unexpected template route');
  }
}

class AuditRequests implements AuditService {
  Completer<void>? detailBarrier;
  bool denyDetail = false;
  final paths = <String>[];
  @override
  Future<Map<String, Object?>> get(
      String path, String tenant, String location) async {
    paths.add(path);
    if (path.startsWith('/')) {
      if (detailBarrier != null) await detailBarrier!.future;
      if (denyDetail) throw const AuditException(403);
      return {'id': '1', 'requestId': 'OLD PRIVATE DETAIL'};
    }
    final offset = Uri.parse(path).queryParameters['offset'];
    return {
      'items': List.generate(
          offset == '0' ? 25 : 1,
          (index) => {
                'id': '${index + 1}',
                'action': location == '3'
                    ? 'NORTH EVENT $index'
                    : 'SOUTH EVENT $index',
                'subjectType': 'customer',
                'subjectId': '1',
                'actorName': 'Admin',
                'createdAt': '2026-01-01T00:00:00Z',
              })
    };
  }
}

void main() {
  testWidgets(
      'audit protected route clears filters and late detail on location change and sign out',
      (tester) async {
    final transport = ContextTransport();
    final facade = StaffAuthFacade(transport, MemoryCredentials());
    final auth = StaffAuthController(StaffAuthService(facade));
    final context = StaffContextController(
        StaffContextService(StaffContextFacade(facade, transport)));
    final shell = ShellController.service(SessionService(NoSession()));
    final requests = AuditRequests();
    final audit = AuditController(requests, context);
    await shell.load();
    await tester.pumpWidget(FoundationApp(
        controller: shell,
        staffAuth: auth,
        staffContext: context,
        audit: audit));
    await auth.signIn('user', 'password');
    await tester.pumpAndSettle();
    await tester.tap(find.text('Garage'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('North'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Audit inspection'));
    await tester.pumpAndSettle();
    expect(find.text('Location: North'), findsOneWidget);
    await tester.tap(find.text('Filters'));
    await tester.pumpAndSettle();
    final reason = find.widgetWithText(TextField, 'Reason');
    await tester.ensureVisible(reason);
    await tester.enterText(reason, 'private filter');
    await tester.ensureVisible(find.text('Apply filters'));
    await tester.tap(find.text('Apply filters'));
    await tester.pumpAndSettle();
    expect(Uri.parse(requests.paths.last).queryParameters['reason'],
        'private filter');
    await tester.scrollUntilVisible(find.text('Next'), 500,
        scrollable: find
            .descendant(
                of: find.byType(ListView).last,
                matching: find.byType(Scrollable))
            .first);
    await tester.tap(find.text('Next'));
    await tester.pumpAndSettle();
    expect(Uri.parse(requests.paths.last).queryParameters['offset'], '25');
    await tester.scrollUntilVisible(
        find.text('NORTH EVENT 0 — Customer (customer) #1'), -500,
        scrollable: find
            .descendant(
                of: find.byType(ListView).last,
                matching: find.byType(Scrollable))
            .first);
    requests.detailBarrier = Completer<void>();
    await tester.tap(find.text('NORTH EVENT 0 — Customer (customer) #1'));
    await tester.pump();
    await tester.tap(find.byTooltip('Change tenant or location').last);
    await tester.pumpAndSettle();
    await tester.tap(find.text('Garage'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('South'));
    await tester.pumpAndSettle();
    expect(find.text('Location: South'), findsOneWidget);
    expect(audit.filters, isEmpty);
    expect(audit.offset, 0);
    expect(find.text('SOUTH EVENT 0 — Customer (customer) #1'), findsOneWidget);
    requests.detailBarrier!.complete();
    await tester.pumpAndSettle();
    expect(find.textContaining('OLD PRIVATE DETAIL'), findsNothing);
    await tester.tap(find.text('Filters'));
    await tester.pumpAndSettle();
    expect(
        tester
            .widget<TextField>(find.widgetWithText(TextField, 'Reason'))
            .controller!
            .text,
        isEmpty);
    await tester.tap(find.byTooltip('Sign out').last);
    await tester.pumpAndSettle();
    expect(find.text('Audit inspection'), findsNothing);
    expect(audit.items, isEmpty);
    audit.dispose();
  });

  testWidgets('audit detail forbidden removes prior list contents',
      (tester) async {
    final transport = ContextTransport();
    final facade = StaffAuthFacade(transport, MemoryCredentials());
    final auth = StaffAuthController(StaffAuthService(facade));
    final context = StaffContextController(
        StaffContextService(StaffContextFacade(facade, transport)));
    final shell = ShellController.service(SessionService(NoSession()));
    final audit = AuditController(AuditRequests()..denyDetail = true, context);
    await shell.load();
    await tester.pumpWidget(FoundationApp(
        controller: shell,
        staffAuth: auth,
        staffContext: context,
        audit: audit));
    await auth.signIn('user', 'password');
    await tester.pumpAndSettle();
    await tester.tap(find.text('Garage'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('North'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Audit inspection'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('NORTH EVENT 0 — Customer (customer) #1'));
    await tester.pumpAndSettle();
    expect(find.text('Access forbidden.'), findsOneWidget);
    expect(find.textContaining('NORTH EVENT'), findsNothing);
    expect(audit.items, isEmpty);
    audit.dispose();
  });

  testWidgets(
      'template editor shows selection and discards it on location change',
      (tester) async {
    final transport = ContextTransport();
    final facade = StaffAuthFacade(transport, MemoryCredentials());
    final auth = StaffAuthController(StaffAuthService(facade));
    final context = StaffContextController(
        StaffContextService(StaffContextFacade(facade, transport)));
    final shell = ShellController.service(SessionService(NoSession()));
    final templates = TemplateController(TemplateRequests(), context);
    await shell.load();
    await tester.pumpWidget(FoundationApp(
        controller: shell,
        staffAuth: auth,
        staffContext: context,
        templates: templates));
    await auth.signIn('user', 'password');
    await tester.pumpAndSettle();
    await tester.tap(find.text('Garage'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('North'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Maintenance templates'));
    await tester.pumpAndSettle();
    expect(find.text('Tenant: Garage'), findsOneWidget);
    expect(find.text('Location: North'), findsOneWidget);
    await tester.tap(find.text('NORTH DATA'));
    await tester.pumpAndSettle();
    expect(find.text('Tenant: Garage'), findsOneWidget);
    await tester.tap(find.text('North service — revision 1'));
    await tester.pumpAndSettle();
    expect(find.text('Location: North'), findsOneWidget);
    await tester.ensureVisible(find.text('Edit draft'));
    await tester.tap(find.text('Edit draft'));
    await tester.pumpAndSettle();
    expect(find.text('Template editor'), findsOneWidget);
    expect(find.text('Tenant: Garage'), findsOneWidget);
    expect(find.text('Location: North'), findsOneWidget);
    await tester.tap(find.byTooltip('Change tenant or location').last);
    await tester.pumpAndSettle();
    expect(find.text('North service'), findsNothing);
    expect(find.text('Template editor'), findsNothing);
    await tester.tap(find.text('Garage'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('South'));
    await tester.pumpAndSettle();
    expect(find.text('Location: South'), findsOneWidget);
    expect(find.text('SOUTH DATA'), findsOneWidget);
    expect(find.text('NORTH DATA'), findsNothing);
    expect(find.text('North service'), findsNothing);
    await tester.tap(find.byTooltip('Change tenant or location').last);
    await tester.pumpAndSettle();
    await tester.tap(find.text('Other'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('North'));
    await tester.pumpAndSettle();
    expect(find.text('Tenant: Other'), findsOneWidget);
    expect(find.text('Location: North'), findsOneWidget);
    expect(find.text('SOUTH DATA'), findsNothing);
    templates.dispose();
  });

  testWidgets('late template response cannot cross selection changes',
      (tester) async {
    final transport = ContextTransport();
    final facade = StaffAuthFacade(transport, MemoryCredentials());
    final auth = StaffAuthController(StaffAuthService(facade));
    final context = StaffContextController(
        StaffContextService(StaffContextFacade(facade, transport)));
    final shell = ShellController.service(SessionService(NoSession()));
    final requests = TemplateRequests()..northBarrier = Completer<void>();
    final templates = TemplateController(requests, context);
    await shell.load();
    await tester.pumpWidget(FoundationApp(
        controller: shell,
        staffAuth: auth,
        staffContext: context,
        templates: templates));
    await auth.signIn('user', 'password');
    await tester.pumpAndSettle();
    await tester.tap(find.text('Garage'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('North'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Maintenance templates'));
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 300));
    await tester.tap(find.byTooltip('Change tenant or location').last);
    await tester.pumpAndSettle();
    await tester.tap(find.text('Garage'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('South'));
    await tester.pumpAndSettle();
    expect(find.text('SOUTH DATA'), findsOneWidget);
    requests.northBarrier!.complete();
    await tester.pumpAndSettle();
    expect(find.text('SOUTH DATA'), findsOneWidget);
    expect(find.text('NORTH DATA'), findsNothing);
    expect(templates.error, isNull);
    templates.dispose();
  });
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

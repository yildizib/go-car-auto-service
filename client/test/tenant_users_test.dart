import 'dart:async';
import 'dart:convert';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:material_ui/material_ui.dart';
import 'package:go_electric_client/core/staff_auth.dart';
import 'package:go_electric_client/core/tenant_user.dart';
import 'package:go_electric_client/facade/staff_auth_facade.dart';
import 'package:go_electric_client/facade/staff_auth_transport.dart';
import 'package:go_electric_client/facade/tenant_users_facade.dart';
import 'package:go_electric_client/facade/staff_context_facade.dart';
import 'package:go_electric_client/service/staff_auth_service.dart';
import 'package:go_electric_client/service/staff_context_service.dart';
import 'package:go_electric_client/ui_service/staff_auth_controller.dart';
import 'package:go_electric_client/ui_service/staff_context_controller.dart';
import 'package:go_electric_client/service/tenant_users_service.dart';
import 'package:go_electric_client/ui/tenant_users_screen.dart';
import 'package:go_electric_client/ui_service/tenant_users_controller.dart';

class MemoryCredentials implements StaffCredentialStore {
  StaffCredentials? value;
  @override
  Future<StaffCredentials?> read() async => value;
  @override
  Future<void> replace(StaffCredentials credentials) async =>
      value = credentials;
  @override
  Future<void> clear() async => value = null;
}

class FakeUsers implements TenantUsersFacade {
  String name = 'Reader';
  int version = 1;
  List<String> roles = [];
  int creates = 0, assignments = 0, resets = 0;
  Completer<void>? createBarrier;
  Completer<void>? listBarrier;
  Completer<void>? resetBarrier;
  Completer<void>? assignmentBarrier;
  Completer<void>? detailBarrier;
  bool paged = false;
  String? lastUpdateVersion;

  TenantUser get user => TenantUser('9', name, 'active', '$version');

  @override
  Future<List<TenantUser>> list(
      String tenant, String location, int offset) async {
    final snapshot = user;
    final barrier = listBarrier;
    if (barrier != null) await barrier.future;
    if (paged) {
      return offset == 0
          ? List.generate(
              25, (i) => TenantUser('${i + 1}', 'User $i', 'active', '1'))
          : [const TenantUser('26', 'Second page', 'active', '1')];
    }
    return offset == 0 ? [snapshot] : [];
  }

  @override
  Future<TenantUserDetail> detail(
      String tenant, String location, String id) async {
    final snapshot = TenantUserDetail(user, List.of(roles), []);
    if (detailBarrier != null) await detailBarrier!.future;
    return snapshot;
  }

  @override
  Future<Map<String, List<Map<String, String>>>> options(
          String tenant, String location) async =>
      {
        'roles': [
          {'id': '7', 'name': 'Chief'}
        ],
        'locations': [
          {'id': '3', 'name': 'North'}
        ],
      };

  @override
  Future<String> create(
      String tenant, String location, String login, String name) async {
    creates++;
    final barrier = createBarrier;
    if (barrier != null) await barrier.future;
    return 'created-secret';
  }

  @override
  Future<String> reset(String tenant, String location, TenantUser user) async {
    resets++;
    expect(user.version, '$version');
    if (resetBarrier != null) await resetBarrier!.future;
    version++;
    return 'reset-secret';
  }

  @override
  Future<void> assign(String tenant, String location, TenantUser user,
      String kind, String target, bool granted) async {
    assignments++;
    expect(user.version, '$version');
    if (assignmentBarrier != null) await assignmentBarrier!.future;
    version++;
    roles = granted ? ['7'] : [];
  }

  @override
  Future<TenantUser> update(String tenant, String location, TenantUser user,
      String name, String status) async {
    lastUpdateVersion = user.version;
    expect(user.version, '$version');
    version++;
    this.name = name;
    return this.user;
  }
}

class UsersHarness {
  UsersHarness() {
    final transport = StaffHttpTransport(Uri.parse('https://example.test'),
        client: MockClient((_) async => http.Response('{}', 200)));
    final facade = StaffAuthFacade(transport, MemoryCredentials());
    auth = StaffAuthController(StaffAuthService(facade))
      ..state = StaffAuthView.ready;
    context = StaffContextController(
        StaffContextService(StaffContextFacade(facade, transport)))
      ..selection = const ContextSelection(
          ContextOption('1', 'Garage'), ContextOption('3', 'North'));
    controller =
        TenantUsersController(TenantUsersService(users), context, auth);
  }
  final users = FakeUsers();
  late final StaffAuthController auth;
  late final StaffContextController context;
  late final TenantUsersController controller;
  void select(String tenant, String location) {
    context.selection = ContextSelection(ContextOption(tenant, 'Other garage'),
        ContextOption(location, 'South'));
    context.notifyListeners();
  }

  void signOut() {
    auth.state = StaffAuthView.signedOut;
    auth.notifyListeners();
  }
}

void main() {
  testWidgets('pagination advances and returns to the first page',
      (tester) async {
    final h = UsersHarness();
    h.users.paged = true;
    await tester.pumpWidget(
        MaterialApp(home: TenantUsersScreen(controller: h.controller)));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Next'));
    await tester.pumpAndSettle();
    expect(find.text('Second page'), findsOneWidget);
    expect(find.text('Offset 25'), findsOneWidget);
    await tester.tap(find.text('Previous'));
    await tester.pumpAndSettle();
    expect(find.text('Offset 0'), findsOneWidget);
    await tester.pumpWidget(const SizedBox());
    h.controller.dispose();
  });

  testWidgets(
      'serializes assignments and discards delayed reset after sign-out',
      (tester) async {
    final h = UsersHarness();
    await tester.pumpWidget(
        MaterialApp(home: TenantUsersScreen(controller: h.controller)));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Reader'));
    await tester.pumpAndSettle();
    h.users.assignmentBarrier = Completer<void>();
    await tester.tap(find.text('Chief'));
    await tester.pump();
    expect(h.controller.busy, isTrue);
    expect(await h.controller.assign('role', '7', true), isFalse);
    expect(h.users.assignments, 1);
    h.users.assignmentBarrier!.complete();
    await tester.pumpAndSettle();
    expect(h.controller.detail?.user.version, '2');
    h.users.resetBarrier = Completer<void>();
    await tester.ensureVisible(find.text('Issue temporary password'));
    await tester.tap(find.text('Issue temporary password'));
    await tester.pump();
    expect(h.controller.busy, isTrue);
    h.signOut();
    await tester.pumpAndSettle();
    expect(find.text('Edit membership'), findsNothing);
    h.users.resetBarrier!.complete();
    await tester.pumpAndSettle();
    expect(find.textContaining('reset-secret'), findsNothing);
    expect(h.controller.detail, isNull);
    expect(h.controller.options['roles'], isEmpty);
    await tester.pumpWidget(const SizedBox());
    h.controller.dispose();
  });

  testWidgets('late membership detail cannot open an old-context dialog',
      (tester) async {
    final h = UsersHarness();
    await tester.pumpWidget(
        MaterialApp(home: TenantUsersScreen(controller: h.controller)));
    await tester.pumpAndSettle();
    h.users.detailBarrier = Completer<void>();
    await tester.tap(find.text('Reader'));
    await tester.pump();
    h.select('2', '4');
    await tester.pumpAndSettle();
    h.users.detailBarrier!.complete();
    await tester.pumpAndSettle();
    expect(find.text('Edit membership'), findsNothing);
    expect(h.controller.detail, isNull);
    expect(h.controller.options['roles'], isEmpty);
    await tester.pumpWidget(const SizedBox());
    h.controller.dispose();
  });

  testWidgets('context switch dismisses edit and visible credential dialogs',
      (tester) async {
    final h = UsersHarness();
    await tester.pumpWidget(
        MaterialApp(home: TenantUsersScreen(controller: h.controller)));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Reader'));
    await tester.pumpAndSettle();
    await tester.enterText(find.byType(TextField).first, 'unsaved name');
    h.select('2', '4');
    await tester.pumpAndSettle();
    expect(find.text('Edit membership'), findsNothing);
    expect(find.text('unsaved name'), findsNothing);
    expect(h.controller.detail, isNull);
    expect(h.controller.options['roles'], isEmpty);
    await tester.tap(find.text('Reader'));
    await tester.pumpAndSettle();
    await tester.ensureVisible(find.text('Issue temporary password'));
    await tester.tap(find.text('Issue temporary password'));
    await tester.pumpAndSettle();
    expect(find.textContaining('reset-secret'), findsOneWidget);
    h.select('1', '3');
    await tester.pumpAndSettle();
    expect(find.textContaining('reset-secret'), findsNothing);
    expect(find.text('Edit membership'), findsNothing);
    await tester.pumpWidget(const SizedBox());
    h.controller.dispose();
  });

  testWidgets('cancelling a pending create does not reopen a credential dialog',
      (tester) async {
    final h = UsersHarness();
    await tester.pumpWidget(
        MaterialApp(home: TenantUsersScreen(controller: h.controller)));
    await tester.pumpAndSettle();
    await tester.tap(find.byTooltip('Create user'));
    await tester.pumpAndSettle();
    await tester.enterText(find.byType(TextField).first, 'new');
    await tester.enterText(find.byType(TextField).last, 'New');
    h.users.createBarrier = Completer<void>();
    await tester.tap(find.text('Create'));
    await tester.pump();
    await tester.tap(find.text('Cancel'));
    await tester.pump();
    h.users.createBarrier!.complete();
    await tester.pumpAndSettle();
    expect(find.textContaining('created-secret'), findsNothing);
    await tester.pumpWidget(const SizedBox());
    h.controller.dispose();
  });

  testWidgets('header and real create, assignment, reset and edit workflow',
      (tester) async {
    final h = UsersHarness();
    await tester.pumpWidget(
        MaterialApp(home: TenantUsersScreen(controller: h.controller)));
    await tester.pumpAndSettle();
    expect(find.text('Tenant: Garage'), findsOneWidget);
    expect(find.text('Location: North'), findsOneWidget);
    await tester.tap(find.byTooltip('Create user'));
    await tester.pumpAndSettle();
    await tester.enterText(find.byType(TextField).first, 'new');
    await tester.enterText(find.byType(TextField).last, 'New user');
    await tester.tap(find.text('Create'));
    await tester.pumpAndSettle();
    expect(find.textContaining('created-secret'), findsOneWidget);
    await tester.tap(find.text('Close'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Reader'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Chief'));
    await tester.pumpAndSettle();
    expect(h.users.assignments, 1);
    await tester.ensureVisible(find.text('Issue temporary password'));
    await tester.tap(find.text('Issue temporary password'));
    await tester.pumpAndSettle();
    expect(find.textContaining('reset-secret'), findsOneWidget);
    await tester.tap(find.text('Close'));
    await tester.pumpAndSettle();
    await tester.enterText(find.byType(TextField).first, 'Updated');
    await tester.tap(find.text('Save'));
    await tester.pumpAndSettle();
    expect(h.users.lastUpdateVersion, '3');
    expect(find.text('Updated'), findsOneWidget);
    await tester.pumpWidget(const SizedBox());
    h.controller.dispose();
  });

  testWidgets(
      'context change removes forms and credentials; late results cannot return',
      (tester) async {
    final h = UsersHarness();
    await tester.pumpWidget(
        MaterialApp(home: TenantUsersScreen(controller: h.controller)));
    await tester.pumpAndSettle();
    await tester.tap(find.byTooltip('Create user'));
    await tester.pumpAndSettle();
    await tester.enterText(find.byType(TextField).first, 'old-login');
    await tester.enterText(find.byType(TextField).last, 'Old name');
    h.users.createBarrier = Completer<void>();
    await tester.tap(find.text('Create'));
    await tester.pump();
    expect(h.controller.busy, isTrue);
    expect(await h.controller.create('again', 'Again'), isNull);
    expect(h.users.creates, 1);
    h.select('2', '4');
    await tester.pumpAndSettle();
    expect(find.text('Create user'), findsNothing);
    expect(find.text('Tenant: Other garage'), findsOneWidget);
    expect(find.text('Location: South'), findsOneWidget);
    h.users.createBarrier!.complete();
    await tester.pumpAndSettle();
    expect(find.textContaining('created-secret'), findsNothing);
    await tester.tap(find.byTooltip('Create user'));
    await tester.pumpAndSettle();
    expect(find.text('old-login'), findsNothing);
    expect(find.text('Old name'), findsNothing);
    await tester.tap(find.text('Cancel'));
    await tester.pumpAndSettle();
    h.users.createBarrier = null;
    await tester.tap(find.byTooltip('Create user'));
    await tester.pumpAndSettle();
    await tester.enterText(find.byType(TextField).first, 'new');
    await tester.enterText(find.byType(TextField).last, 'New');
    await tester.tap(find.text('Create'));
    await tester.pumpAndSettle();
    expect(find.textContaining('created-secret'), findsOneWidget);
    h.signOut();
    await tester.pumpAndSettle();
    expect(find.textContaining('created-secret'), findsNothing);
    expect(h.controller.users, isEmpty);
    expect(h.controller.detail, isNull);
    expect(h.controller.options['roles'], isEmpty);
    await tester.pumpWidget(const SizedBox());
    h.controller.dispose();
  });

  testWidgets('old list response is discarded after context switch',
      (tester) async {
    final h = UsersHarness();
    h.users.listBarrier = Completer<void>();
    await tester.pumpWidget(
        MaterialApp(home: TenantUsersScreen(controller: h.controller)));
    await tester.pump();
    final old = h.users.listBarrier!;
    h.users.listBarrier = null;
    h.users.name = 'New context user';
    h.select('2', '4');
    await tester.pumpAndSettle();
    expect(find.text('New context user'), findsOneWidget);
    old.complete();
    await tester.pumpAndSettle();
    expect(find.text('Reader'), findsNothing);
    expect(find.text('New context user'), findsOneWidget);
    await tester.pumpWidget(const SizedBox());
    h.controller.dispose();
  });

  testWidgets('shows memberships and sends a versioned tenant-scoped edit',
      (tester) async {
    var name = 'Reader';
    var version = '1';
    var roles = <String>[];
    final client = MockClient((request) async {
      if (request.url.path.endsWith('/sign-in')) {
        return http.Response(
            jsonEncode({
              'userId': '1',
              'mustChangePassword': false,
              'accessToken': 'A' * 43,
              'refreshToken': 'B' * 43
            }),
            200);
      }
      expect(request.headers['x-tenant-id'], '1');
      expect(request.headers['x-location-id'], '3');
      expect(request.headers['authorization'], 'Bearer ${'A' * 43}');
      if (request.method == 'POST') {
        if (request.url.path.endsWith('/credentials')) version = '4';
        return http.Response(
            jsonEncode({'id': '10', 'temporaryPassword': 'temp-secret'}), 200);
      }
      if (request.method == 'PUT') {
        expect((jsonDecode(request.body) as Map)['version'], '2');
        roles = ['7'];
        version = '3';
        return http.Response(jsonEncode({'updated': true}), 200);
      }
      if (request.method == 'PATCH') {
        final body = jsonDecode(request.body) as Map;
        expect(body['version'], '1');
        name = body['displayName'] as String;
        version = '2';
        return http.Response(
            jsonEncode({
              'id': '9',
              'displayName': name,
              'status': 'inactive',
              'version': version
            }),
            200);
      }
      if (request.url.path.endsWith('/options')) {
        return http.Response(
            jsonEncode({
              'roles': [
                {'id': '7', 'name': 'Chief'}
              ],
              'locations': []
            }),
            200);
      }
      if (request.url.path.endsWith('/9')) {
        return http.Response(
            jsonEncode({
              'id': '9',
              'displayName': name,
              'status': 'active',
              'version': version,
              'roleIds': roles,
              'locationIds': <String>[],
            }),
            200);
      }
      return http.Response(
          jsonEncode({
            'items': [
              {
                'id': '9',
                'displayName': name,
                'status': 'active',
                'version': version
              }
            ]
          }),
          200);
    });
    final transport =
        StaffHttpTransport(Uri.parse('https://example.test'), client: client);
    final auth = StaffAuthFacade(transport, MemoryCredentials());
    await tester.runAsync(() => auth.signIn('user', 'password123'));
    final authController = StaffAuthController(StaffAuthService(auth))
      ..state = StaffAuthView.ready;
    final contextController = StaffContextController(
        StaffContextService(StaffContextFacade(auth, transport)))
      ..selection = const ContextSelection(
          ContextOption('1', 'Garage'), ContextOption('3', 'North'));
    final controller = TenantUsersController(
        TenantUsersService(TenantUsersFacade(auth, transport)),
        contextController,
        authController);
    await tester.pumpWidget(
        MaterialApp(home: TenantUsersScreen(controller: controller)));
    await tester.runAsync(
        () => Future<void>.delayed(const Duration(milliseconds: 100)));
    await tester.pumpAndSettle();
    expect(find.text('Reader'), findsOneWidget);
    await tester.runAsync(() => controller.select(0));
    expect(controller.detail?.user.displayName, 'Reader');
    await tester.runAsync(() => controller.save(0, 'Updated', 'active'));
    await tester.pumpAndSettle();
    expect(find.text('Updated'), findsOneWidget);
    await tester.runAsync(() => controller.select(0));
    expect(await tester.runAsync(() => controller.assign('role', '7', true)),
        true);
    expect(controller.detail?.roleIds, ['7']);
    expect(await tester.runAsync(() => controller.reset()), 'temp-secret');
    expect(await tester.runAsync(() => controller.create('new', 'New')),
        'temp-secret');
  });
}

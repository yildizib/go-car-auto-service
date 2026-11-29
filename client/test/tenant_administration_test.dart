import 'dart:async';
import 'dart:convert';

import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:material_ui/material_ui.dart';
import 'package:go_electric_client/core/context.dart';
import 'package:go_electric_client/facade/session_facade.dart';
import 'package:go_electric_client/facade/staff_auth_transport.dart';
import 'package:go_electric_client/service/session_service.dart';
import 'package:go_electric_client/service/staff_auth_service.dart';
import 'package:go_electric_client/service/staff_context_service.dart';
import 'package:go_electric_client/service/tenant_administration_service.dart';
import 'package:go_electric_client/ui/tenant_administration_screen.dart';
import 'package:go_electric_client/ui/shell.dart';
import 'package:go_electric_client/ui_service/shell_controller.dart';
import 'package:go_electric_client/ui_service/staff_auth_controller.dart';
import 'package:go_electric_client/ui_service/staff_context_controller.dart';
import 'package:go_electric_client/ui_service/tenant_administration_controller.dart';
import 'package:go_electric_client/ui/tenant_users_screen.dart';
import 'tenant_users_test.dart' as users_fixture;

class _Session implements SessionFacade {
  @override
  Future<ActiveContext?> activeContext() async => null;
}

class _AuthService implements StaffAuthService {
  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

class _ContextService implements StaffContextService {
  Completer<ContextSelection>? pending;
  @override
  Future<ContextSelection> select(String tenant, String location) async =>
      pending?.future ??
      ContextSelection(
          ContextOption(tenant, 'Garage'), ContextOption(location, 'North'));
  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

class _AdminService implements TenantAdministrationService {
  Set<String> access = {'role.manage', 'location.manage', 'tenant.settings'};
  final calls = <String>[];
  Map<String, Object?>? lastBody;
  Map<String, Object?>? lastWrite;
  final role = <String, Object?>{
    'id': '4',
    'name': 'Mechanic',
    'version': '1',
    'status': 'active',
    'protectedAdmin': false,
  };
  final protected = <String, Object?>{
    'id': '5',
    'name': 'Tenant Admin',
    'version': '1',
    'status': 'active',
    'protectedAdmin': true,
  };
  final location = <String, Object?>{
    'id': '3',
    'name': 'North',
    'version': '2',
    'status': 'active',
  };
  @override
  Future<Map<String, Object?>> request(
      String method, String path, String tenant, String locationId,
      [Map<String, Object?>? body]) async {
    calls.add('$method $path');
    lastBody = body;
    if (method != 'GET') {
      lastWrite = body;
      return {'updated': true};
    }
    return switch (path) {
      '/access' => {'items': access.toList()},
      '/roles' => {
          'items': [role, protected]
        },
      '/roles/catalog' => {
          'items': ['customer.read', 'role.manage']
        },
      '/roles/4' => role,
      '/roles/5' => protected,
      '/roles/4/permissions' => {
          'items': ['customer.read']
        },
      '/roles/5/permissions' => {
          'items': ['role.manage']
        },
      '/locations' => {
          'items': [location]
        },
      '/locations/3' => location,
      '/settings' => {
          'id': '1',
          'name': 'Garage',
          'version': '3',
          'status': 'active',
          'defaultLocale': 'en',
        },
      _ => throw StateError('Unexpected $path'),
    };
  }
}

class _Harness {
  _Harness() {
    auth = StaffAuthController(_AuthService())..state = StaffAuthView.ready;
    context = StaffContextController(contextService)
      ..selection = const ContextSelection(
          ContextOption('1', 'Garage'), ContextOption('3', 'North'));
    controller = TenantAdministrationController(service, context, auth);
    shell = ShellController.service(SessionService(_Session()))
      ..applyStaffSelection('Garage', 'North');
  }
  final service = _AdminService();
  final contextService = _ContextService();
  late final StaffAuthController auth;
  late final StaffContextController context;
  late final TenantAdministrationController controller;
  late final ShellController shell;
  void dispose() {
    controller.dispose();
    context.dispose();
    auth.dispose();
    shell.dispose();
  }
}

void main() {
  for (final entry in {
    'en': [
      'Roles',
      'Customer — Read',
      'Tenant users',
      'Edit membership',
      'Enter a valid login and display name.'
    ],
    'tr': [
      'Roller',
      'Müşteri — Görüntüle',
      'İşletme kullanıcıları',
      'Üyeliği düzenle',
      'Geçerli bir kullanıcı adı ve görünen ad girin.'
    ],
    'es': [
      'Roles',
      'Cliente — Consultar',
      'Usuarios de la empresa',
      'Editar membresía',
      'Introduzca un usuario y nombre visible válidos.'
    ],
  }.entries) {
    testWidgets('administration and users in ${entry.key} at narrow size',
        (tester) async {
      tester.view.physicalSize = const Size(320, 700);
      tester.view.devicePixelRatio = 1;
      addTearDown(tester.view.resetPhysicalSize);
      addTearDown(tester.view.resetDevicePixelRatio);
      Widget app(Widget child) => MaterialApp(
            locale: Locale(entry.key),
            supportedLocales: const [Locale('en'), Locale('tr'), Locale('es')],
            localizationsDelegates: GlobalMaterialLocalizations.delegates,
            home: child,
          );
      final h = _Harness();
      await tester.pumpWidget(
          app(TenantRolesScreen(controller: h.controller, shell: h.shell)));
      await tester.pumpAndSettle();
      expect(find.text(entry.value[0]), findsOneWidget);
      await tester.tap(find.text('Mechanic'));
      await tester.pumpAndSettle();
      await tester.scrollUntilVisible(find.text('customer.read'), 150,
          scrollable: find.byType(Scrollable).first);
      expect(find.text('customer.read'), findsOneWidget);
      expect(find.text(entry.value[1]), findsOneWidget);
      expect(find.text('Mechanic'), findsWidgets);
      final u = users_fixture.UsersHarness();
      await tester.pumpWidget(app(TenantUsersScreen(controller: u.controller)));
      await tester.pumpAndSettle();
      expect(find.text(entry.value[2]), findsOneWidget);
      await tester.tap(find.text('Reader'));
      await tester.pumpAndSettle();
      expect(find.text(entry.value[3]), findsOneWidget);
      expect(find.text('Chief'), findsOneWidget);
      Navigator.of(tester.element(find.byType(AlertDialog))).pop();
      await tester.pumpAndSettle();
      await tester.tap(find.byIcon(Icons.person_add));
      await tester.pumpAndSettle();
      await u.controller.create('', '');
      await tester.pump();
      expect(find.text(entry.value[4]), findsOneWidget);
      expect(tester.takeException(), isNull);
      await tester.pumpWidget(const SizedBox());
      u.controller.dispose();
      h.dispose();
    });
  }
  testWidgets('role matrix writes a versioned grant and protects admin',
      (tester) async {
    final h = _Harness();
    await tester.pumpWidget(MaterialApp(
        home: TenantRolesScreen(controller: h.controller, shell: h.shell)));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Mechanic'));
    await tester.pumpAndSettle();
    expect(find.text('customer.read'), findsOneWidget);
    await tester.ensureVisible(find.text('role.manage'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('role.manage'));
    await tester.pumpAndSettle();
    expect(h.service.calls, contains('PUT /roles/4/permissions/role.manage'));
    expect(h.service.lastWrite, {'version': '1', 'granted': true});
    await tester.ensureVisible(find.text('Tenant Admin'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Tenant Admin'));
    await tester.pumpAndSettle();
    expect(find.text('Tenant Admin is protected and cannot be edited.'),
        findsOneWidget);
    expect(
        tester
            .widget<CheckboxListTile>(find.byType(CheckboxListTile).first)
            .onChanged,
        isNull);
    await tester.pumpWidget(const SizedBox());
    h.dispose();
  });

  testWidgets('location and settings forms send versioned edits',
      (tester) async {
    final h = _Harness();
    await tester.pumpWidget(MaterialApp(
        home: TenantLocationsScreen(controller: h.controller, shell: h.shell)));
    await tester.pumpAndSettle();
    await tester.tap(find.text('North').last);
    await tester.pumpAndSettle();
    await tester.enterText(find.byType(TextField), 'South');
    await tester.tap(find.text('Save'));
    await tester.pumpAndSettle();
    expect(h.service.calls, contains('PATCH /locations/3'));
    expect(h.service.lastWrite,
        {'version': '2', 'name': 'South', 'status': 'active'});
    await tester.pumpWidget(MaterialApp(
        home: TenantSettingsScreen(controller: h.controller, shell: h.shell)));
    await tester.pumpAndSettle();
    await tester.enterText(find.byType(TextField), 'Renamed');
    await tester.tap(find.text('Save'));
    await tester.pumpAndSettle();
    expect(h.service.calls, contains('PATCH /settings'));
    expect(h.service.lastWrite,
        {'version': '3', 'name': 'Renamed', 'defaultLocale': 'en'});
    await tester.pumpWidget(const SizedBox());
    h.dispose();
  });

  test('mutation rejects completion after selection changes in revalidation',
      () async {
    final h = _Harness();
    await h.controller.refreshAccess();
    h.contextService.pending = Completer<ContextSelection>();
    final update = h.controller.create('/locations', 'New');
    await Future<void>.delayed(Duration.zero);
    h.context.reset();
    h.context.selection = const ContextSelection(
        ContextOption('2', 'Other'), ContextOption('8', 'Elsewhere'));
    h.context.notifyListeners();
    h.contextService.pending!.complete(const ContextSelection(
        ContextOption('1', 'Garage'), ContextOption('3', 'North')));
    await expectLater(update, throwsStateError);
    expect(h.context.selection!.tenant.id, '2');
    h.dispose();
  });

  testWidgets('revoked access clears previously displayed role data',
      (tester) async {
    final h = _Harness();
    await tester.pumpWidget(MaterialApp(
        home: TenantRolesScreen(controller: h.controller, shell: h.shell)));
    await tester.pumpAndSettle();
    expect(find.text('Mechanic'), findsOneWidget);
    h.service.access.clear();
    await h.controller.refreshAccess();
    await tester.pumpAndSettle();
    expect(find.text('Mechanic'), findsNothing);
    expect(find.text('Access forbidden.'), findsOneWidget);
    await tester.pumpWidget(const SizedBox());
    h.dispose();
  });

  testWidgets('home navigation follows current effective permission keys',
      (tester) async {
    final h = _Harness();
    await tester.pumpWidget(MaterialApp(
      home: Shell(
        controller: h.shell,
        administration: h.controller,
        showTemplates: true,
        showVehicles: true,
        showAudit: true,
        showAppointments: true,
        showIntake: true,
      ),
    ));
    await tester.pumpAndSettle();
    expect(find.text('Roles'), findsOneWidget);
    expect(find.text('Locations'), findsOneWidget);
    expect(find.text('Tenant settings'), findsOneWidget);
    expect(find.text('Tenant users'), findsNothing);
    expect(find.text('Vehicles'), findsNothing);
    expect(find.text('Audit inspection'), findsNothing);
    expect(find.text('Appointments'), findsNothing);
    expect(find.text('Intake flow'), findsNothing);
    h.service.access
      ..clear()
      ..addAll([
        'user.manage',
        'vehicle.read',
        'audit.read',
        'appointment.read',
        'visit.create',
      ]);
    await h.controller.refreshAccess();
    await tester.pumpAndSettle();
    expect(find.text('Roles'), findsNothing);
    expect(find.text('Locations'), findsNothing);
    expect(find.text('Tenant settings'), findsNothing);
    expect(find.text('Tenant users'), findsOneWidget);
    expect(find.text('Vehicles'), findsOneWidget);
    expect(find.text('Audit inspection'), findsOneWidget);
    expect(find.text('Appointments'), findsOneWidget);
    expect(find.text('Intake flow'), findsNothing);
    h.service.access.add('customer.read');
    await h.controller.refreshAccess();
    await tester.pumpAndSettle();
    expect(find.text('Intake flow'), findsOneWidget);
    h.service.access.remove('visit.create');
    await h.controller.refreshAccess();
    await tester.pumpAndSettle();
    expect(find.text('Intake flow'), findsNothing);
    await tester.pumpWidget(const SizedBox());
    h.dispose();
  });

  test('administration transport restricts routes and sends scope', () async {
    final transport = StaffHttpTransport(Uri.parse('https://example.test'),
        client: MockClient((request) async {
      expect(request.headers['authorization'], 'Bearer token');
      expect(request.headers['x-tenant-id'], '1');
      expect(request.headers['x-location-id'], '3');
      expect(jsonDecode(request.body), {'version': '2', 'granted': true});
      return http.Response('{"updated":true}', 200);
    }));
    await transport.sendAdministration(
        'PUT', '/api/v1/staff/administration/roles/4/permissions/customer.read',
        bearer: 'token',
        tenantId: '1',
        locationId: '3',
        body: {'version': '2', 'granted': true});
    expect(
        () => transport.sendAdministration(
            'GET', '/api/v1/staff/administration/roles?all=true',
            bearer: 'token', tenantId: '1', locationId: '3'),
        throwsArgumentError);
    transport.close();
  });
}

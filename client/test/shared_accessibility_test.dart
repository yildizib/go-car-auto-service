import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:go_electric_client/facade/platform_auth_facade.dart';
import 'package:go_electric_client/facade/staff_auth_facade.dart';
import 'package:go_electric_client/facade/staff_secure_store.dart';
import 'package:go_electric_client/service/platform_auth_service.dart';
import 'package:go_electric_client/service/staff_auth_service.dart';
import 'package:go_electric_client/ui/platform_auth/platform_login.dart';
import 'package:go_electric_client/ui/staff_auth_screen.dart';
import 'package:go_electric_client/ui/staff_context_screen.dart';
import 'package:go_electric_client/ui_service/platform_auth_controller.dart';
import 'package:go_electric_client/ui_service/staff_auth_controller.dart';
import 'package:go_electric_client/ui_service/staff_context_controller.dart';
import 'package:go_electric_client/core/context.dart';
import 'package:go_electric_client/service/session_service.dart';
import 'package:go_electric_client/ui/workflow.dart';
import 'package:go_electric_client/ui_service/shell_controller.dart';
import 'staff_auth_test.dart' as staff;
import 'platform_auth_test.dart' as platform;
import 'tenant_users_test.dart' as users;
import 'shell_test.dart' as shell;

Widget app(String language, Widget child) => MaterialApp(
      locale: Locale(language),
      supportedLocales: const [Locale('en'), Locale('tr'), Locale('es')],
      localizationsDelegates: GlobalMaterialLocalizations.delegates,
      home: child,
    );

Finder liveError(String text) => find.ancestor(
      of: find.text(text),
      matching: find.byWidgetPredicate((widget) =>
          widget is Semantics && widget.properties.liveRegion == true),
    );

void main() {
  final labels = {
    'en': [
      'Invalid credentials',
      'Selection no longer available',
      'Unable to sign in'
    ],
    'tr': [
      'Kullanıcı adı veya parola geçersiz',
      'Seçim artık kullanılamıyor',
      'Giriş yapılamadı'
    ],
    'es': [
      'Credenciales no válidas',
      'La selección ya no está disponible',
      'No se pudo iniciar sesión'
    ],
  };
  for (final entry in labels.entries) {
    for (final size in [const Size(320, 568), const Size(1200, 800)]) {
      testWidgets('${entry.key} keyboard and live errors at $size',
          (tester) async {
        tester.view.physicalSize = size;
        tester.view.devicePixelRatio = 1;
        addTearDown(tester.view.resetPhysicalSize);
        addTearDown(tester.view.resetDevicePixelRatio);
        final auth = StaffAuthController(StaffAuthService(StaffAuthFacade(
            staff.FakeTransport(),
            SecureStaffCredentialStore(staff.MemoryBackend()))));
        await tester
            .pumpWidget(app(entry.key, StaffAuthScreen(controller: auth)));
        await tester.sendKeyEvent(LogicalKeyboardKey.tab);
        await tester.pump();
        expect(
            tester
                .widget<EditableText>(find.byType(EditableText).first)
                .focusNode
                .hasFocus,
            isTrue);
        await tester.sendKeyEvent(LogicalKeyboardKey.tab);
        await tester.pump();
        expect(
            tester
                .widget<EditableText>(find.byType(EditableText).last)
                .focusNode
                .hasFocus,
            isTrue);
        auth.state = StaffAuthView.invalid;
        auth.notifyListeners();
        await tester.pump();
        expect(liveError(entry.value[0]), findsOneWidget);
        final context = users.UsersHarness();
        context.context.state = StaffContextView.forbidden;
        await tester.pumpWidget(app(entry.key,
            Scaffold(body: StaffContextScreen(controller: context.context))));
        expect(liveError(entry.value[1]), findsOneWidget);
        final platformAuth = PlatformAuthController(PlatformAuthService(
            PlatformAuthFacade(
                platform.TestTransport(), platform.MemoryStore())));
        await tester.pumpWidget(
            app(entry.key, PlatformLogin(controller: platformAuth)));
        await tester.tap(find.byType(TextField).first);
        await tester.sendKeyEvent(LogicalKeyboardKey.tab);
        await tester.pump();
        expect(
            tester
                .widget<EditableText>(find.byType(EditableText).last)
                .focusNode
                .hasFocus,
            isTrue);
        platformAuth.state = PlatformAuthState.failure;
        platformAuth.notifyListeners();
        await tester.pump();
        expect(liveError(entry.value[2]), findsOneWidget);
        expect(tester.takeException(), isNull);
        await tester.pumpWidget(const SizedBox());
        auth.dispose();
        context.controller.dispose();
        context.context.dispose();
        context.auth.dispose();
        platformAuth.dispose();
      });
    }
  }
  testWidgets('staff sign-in text meets automated contrast guideline',
      (tester) async {
    final semantics = tester.ensureSemantics();
    final auth = StaffAuthController(StaffAuthService(StaffAuthFacade(
        staff.FakeTransport(),
        SecureStaffCredentialStore(staff.MemoryBackend()))));
    await tester.pumpWidget(app('en', StaffAuthScreen(controller: auth)));
    await expectLater(tester, meetsGuideline(textContrastGuideline));
    await tester.pumpWidget(const SizedBox());
    auth.dispose();
    semantics.dispose();
  });
  testWidgets('workflow remains usable with large text on mobile',
      (tester) async {
    tester.view.physicalSize = const Size(320, 568);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);
    final controller = ShellController.service(SessionService(shell.TestSession(
        const ActiveContext(tenant: 'Garage', location: 'North'))));
    await controller.load();
    await tester.pumpWidget(MaterialApp(
      builder: (context, child) => MediaQuery(
          data: MediaQuery.of(context)
              .copyWith(textScaler: const TextScaler.linear(2)),
          child: child!),
      home: WorkflowScreen(
          controller: controller,
          definition: const WorkflowDefinition(
              title: 'Intake', steps: ['First', 'Second'])),
    ));
    await tester.scrollUntilVisible(find.text('Next'), 100,
        scrollable: find.byType(Scrollable).first);
    await tester.tap(find.text('Next'));
    await tester.pump();
    expect(liveError('Second'), findsOneWidget);
    expect(tester.takeException(), isNull);
    await tester.pumpWidget(const SizedBox());
    controller.dispose();
  });
}

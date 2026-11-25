import 'package:material_ui/material_ui.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_electric_client/core/context.dart';
import 'package:go_electric_client/core/platform_context.dart';
import 'package:go_electric_client/facade/platform_session_facade.dart';
import 'package:go_electric_client/service/platform_session_service.dart';
import 'package:go_electric_client/facade/session_facade.dart';
import 'package:go_electric_client/service/session_service.dart';
import 'package:go_electric_client/ui/shell.dart';
import 'package:go_electric_client/ui/app.dart';
import 'package:go_electric_client/ui_service/shell_controller.dart';

class TestSession implements SessionFacade {
  TestSession(this.context);
  final ActiveContext? context;
  @override
  Future<ActiveContext?> activeContext() async => context;
}

class MutableSession implements SessionFacade {
  ActiveContext? context;
  @override
  Future<ActiveContext?> activeContext() async => context;
}

class TestPlatformSession implements PlatformSessionFacade {
  TestPlatformSession(this.context);
  final PlatformContext? context;
  @override
  Future<PlatformContext?> activePlatformContext() async => context;
}

void main() {
  testWidgets('signed-out users do not see protected content', (tester) async {
    final controller =
        ShellController.service(SessionService(TestSession(null)));
    await controller.load();
    await tester.pumpWidget(MaterialApp(home: Shell(controller: controller)));
    expect(find.text('Sign in is not available yet.'), findsOneWidget);
    expect(find.textContaining('Tenant:'), findsNothing);
  });

  testWidgets('protected route remains signed out', (tester) async {
    final controller =
        ShellController.service(SessionService(TestSession(null)));
    await controller.load();
    await tester.pumpWidget(FoundationApp(controller: controller));
    tester.state<NavigatorState>(find.byType(Navigator)).pushNamed('/home');
    await tester.pumpAndSettle();
    expect(find.text('Sign in is not available yet.'), findsOneWidget);
    expect(find.textContaining('Tenant:'), findsNothing);
  });

  testWidgets('non-ready states never expose tenant context', (tester) async {
    final controller =
        ShellController.service(SessionService(TestSession(null)));
    for (final state in [
      ShellState.empty,
      ShellState.error,
      ShellState.forbidden
    ]) {
      controller.state = state;
      await tester.pumpWidget(MaterialApp(home: Shell(controller: controller)));
      expect(find.textContaining('Tenant:'), findsNothing);
    }
  });

  testWidgets('active context remains in the header at narrow and wide widths',
      (tester) async {
    final controller = ShellController.service(SessionService(TestSession(
        const ActiveContext(tenant: 'Example', location: 'Workshop'))));
    await controller.load();
    for (final width in [360.0, 1000.0]) {
      tester.view.physicalSize = Size(width, 800);
      tester.view.devicePixelRatio = 1;
      await tester.pumpWidget(MaterialApp(home: Shell(controller: controller)));
      expect(
          find.descendant(
              of: find.byType(AppBar), matching: find.text('Tenant: Example')),
          findsOneWidget);
      expect(
          find.descendant(
              of: find.byType(AppBar),
              matching: find.text('Location: Workshop')),
          findsOneWidget);
      expect(tester.takeException(), isNull);
    }
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);
  });

  testWidgets('tenant session cannot authenticate platform session',
      (tester) async {
    final service = ShellController.service(SessionService(TestSession(
        const ActiveContext(tenant: 'Example', location: 'Workshop'))));
    final platform = ShellController.platform(
        PlatformSessionService(TestPlatformSession(null)));
    await service.load();
    await platform.load();
    expect(service.state, ShellState.ready);
    expect(platform.state, ShellState.signedOut);
    await tester.pumpWidget(MaterialApp(home: Shell(controller: platform)));
    expect(find.text('Platform administration'), findsOneWidget);
    expect(find.text('Sign in is not available yet.'), findsOneWidget);
    expect(find.textContaining('Tenant:'), findsNothing);
  });
  testWidgets('active context persists across content states and large text',
      (tester) async {
    final controller = ShellController.service(SessionService(TestSession(
        const ActiveContext(tenant: 'Example', location: 'Workshop'))));
    await controller.load();
    tester.view.physicalSize = const Size(360, 800);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);
    for (final state in [
      ShellState.loading,
      ShellState.empty,
      ShellState.error,
      ShellState.forbidden
    ]) {
      controller.state = state;
      await tester.pumpWidget(MaterialApp(
          home: MediaQuery(
        data: const MediaQueryData(textScaler: TextScaler.linear(2)),
        child: Shell(controller: controller),
      )));
      expect(
          find.descendant(
              of: find.byType(AppBar), matching: find.text('Tenant: Example')),
          findsOneWidget);
      expect(
          find.descendant(
              of: find.byType(AppBar),
              matching: find.text('Location: Workshop')),
          findsOneWidget);
      expect(tester.takeException(), isNull);
    }
  });

  testWidgets('declared protected destination requires and tracks session',
      (tester) async {
    final session = MutableSession();
    final controller = ShellController.service(SessionService(session));
    await controller.load();
    await tester
        .pumpWidget(FoundationApp(controller: controller, destinations: {
      '/protected': AppDestination(
          requiresSession: true,
          builder: (_) => const Text('Protected content')),
    }));
    tester
        .state<NavigatorState>(find.byType(Navigator))
        .pushNamed('/protected');
    await tester.pumpAndSettle();
    expect(find.text('Protected content'), findsNothing);
    session.context =
        const ActiveContext(tenant: 'Example', location: 'Workshop');
    await controller.load();
    await tester.pumpAndSettle();
    expect(find.text('Protected content'), findsOneWidget);
    session.context = null;
    await controller.load();
    await tester.pumpAndSettle();
    expect(find.text('Protected content'), findsNothing);
  });
  testWidgets('appointment scaffold stays guarded and uses mobile steps',
      (tester) async {
    final session = MutableSession();
    final controller = ShellController.service(SessionService(session));
    await controller.load();
    tester.view.physicalSize = const Size(360, 800);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);
    await tester.pumpWidget(FoundationApp(controller: controller));
    tester
        .state<NavigatorState>(find.byType(Navigator))
        .pushNamed('/appointments/new');
    await tester.pumpAndSettle();
    expect(find.text('This workflow is not available yet.'), findsNothing);
    session.context =
        const ActiveContext(tenant: 'Example', location: 'Workshop');
    await controller.load();
    await tester.pumpAndSettle();
    expect(find.text('Contact and time'), findsOneWidget);
    expect(find.text('This workflow is not available yet.'), findsOneWidget);
    expect(find.text('Tenant: Example'), findsOneWidget);
    await tester.tap(find.text('Next'));
    await tester.pumpAndSettle();
    expect(find.text('Review'), findsOneWidget);
    await tester.tap(find.text('Back'));
    await tester.pumpAndSettle();
    expect(find.text('Contact and time'), findsOneWidget);
  });

  testWidgets('intake scaffold uses desktop panels and retains header',
      (tester) async {
    final controller = ShellController.service(SessionService(TestSession(
        const ActiveContext(tenant: 'Example', location: 'Workshop'))));
    await controller.load();
    tester.view.physicalSize = const Size(1200, 800);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);
    await tester.pumpWidget(FoundationApp(controller: controller));
    tester.state<NavigatorState>(find.byType(Navigator)).pushNamed('/intake');
    await tester.pumpAndSettle();
    expect(find.byType(ListTile), findsNWidgets(3));
    expect(find.text('Next'), findsNothing);
    expect(find.text('Location: Workshop'), findsOneWidget);
    await tester.tap(find.text('Intake details').first);
    await tester.pumpAndSettle();
    expect(find.text('Intake details'), findsNWidgets(2));
    expect(tester.takeException(), isNull);
  });
}

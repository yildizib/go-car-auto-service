import 'package:material_ui/material_ui.dart';
import '../ui_service/shell_controller.dart';
import '../ui_service/staff_auth_controller.dart';
import '../ui_service/platform_auth_controller.dart';
import 'platform_auth/platform_login.dart';
import 'shell.dart';
import 'staff_auth_screen.dart';
import 'workflow.dart';

/// A presentation route contract; the server remains the authorization boundary.
class AppDestination {
  const AppDestination({required this.requiresSession, required this.builder});
  final bool requiresSession;
  final WidgetBuilder builder;
}

class FoundationApp extends StatelessWidget {
  const FoundationApp(
      {super.key,
      required this.controller,
      this.staffAuth,
      this.platformAuth,
      this.destinations = const {}});
  final ShellController controller;
  final StaffAuthController? staffAuth;
  final PlatformAuthController? platformAuth;

  /// Additional product routes must declare whether they require a session.
  final Map<String, AppDestination> destinations;

  @override
  Widget build(BuildContext context) {
    Widget? signedOut() => controller.isPlatform
        ? (platformAuth == null
            ? null
            : PlatformLogin(controller: platformAuth!))
        : (staffAuth == null ? null : StaffAuthScreen(controller: staffAuth!));
    void signOut() {
      platformAuth?.signOut();
    }

    final routes = <String, AppDestination>{
      ...destinations,
      if (!controller.isPlatform) ...{
        '/appointments/new': AppDestination(
          requiresSession: true,
          builder: (_) => WorkflowScreen(
              controller: controller,
              definition: const WorkflowDefinition(
                title: 'Appointment',
                steps: ['Contact and time', 'Review'],
              )),
        ),
        '/intake': AppDestination(
          requiresSession: true,
          builder: (_) => WorkflowScreen(
              controller: controller,
              definition: const WorkflowDefinition(
                title: 'Intake',
                steps: ['Customer and vehicle', 'Intake details', 'Review'],
              )),
        ),
      },
      '/': AppDestination(
          requiresSession: false,
          builder: (_) => Shell(
              controller: controller,
              signedOutContent: signedOut(),
              onPlatformSignOut: signOut)),
      '/home': AppDestination(
          requiresSession: true,
          builder: (_) =>
              Shell(controller: controller, onPlatformSignOut: signOut)),
    };
    return MaterialApp(
      supportedLocales: controller.isPlatform
          ? const [Locale('en'), Locale('tr'), Locale('es')]
          : const [Locale('en')],
      localizationsDelegates: GlobalMaterialLocalizations.delegates,
      onGenerateRoute: (settings) {
        final destination = routes[settings.name];
        if (destination == null) return null;
        return MaterialPageRoute<void>(
          settings: settings,
          builder: (context) => ListenableBuilder(
            listenable: controller,
            builder: (context, _) =>
                destination.requiresSession && !controller.hasSession
                    ? Shell(
                        controller: controller,
                        signedOutContent: signedOut(),
                        onPlatformSignOut: signOut)
                    : destination.builder(context),
          ),
        );
      },
    );
  }
}

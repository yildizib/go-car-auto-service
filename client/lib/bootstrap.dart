import 'package:flutter/widgets.dart';
import 'core/context.dart';
import 'core/platform_context.dart';
import 'facade/platform_session_facade.dart';
import 'facade/session_facade.dart';
import 'facade/staff_auth_facade.dart';
import 'facade/staff_auth_transport.dart';
import 'facade/staff_secure_store.dart';
import 'service/platform_session_service.dart';
import 'service/session_service.dart';
import 'service/staff_auth_service.dart';
import 'ui/app.dart';
import 'ui_service/shell_controller.dart';
import 'ui_service/staff_auth_controller.dart';

// There is no identity integration yet; never invent an authenticated session.
class UnavailableSession implements SessionFacade {
  @override
  Future<ActiveContext?> activeContext() async => null;
}

class UnavailablePlatformSession implements PlatformSessionFacade {
  @override
  Future<PlatformContext?> activePlatformContext() async => null;
}

void startApp({required bool platform}) {
  WidgetsFlutterBinding.ensureInitialized();
  final controller = platform
      ? ShellController.platform(
          PlatformSessionService(UnavailablePlatformSession()))
      : ShellController.service(SessionService(UnavailableSession()));
  controller.load();
  StaffAuthController? staffAuth;
  if (!platform) {
    const apiBase = String.fromEnvironment('GO_ELECTRIC_API_BASE_URL');
    const allowLoopback =
        bool.fromEnvironment('GO_ELECTRIC_ALLOW_HTTP_LOOPBACK');
    if (apiBase.isNotEmpty) {
      final transport = StaffHttpTransport(Uri.parse(apiBase),
          allowInsecureLoopback: allowLoopback);
      staffAuth = StaffAuthController(StaffAuthService(StaffAuthFacade(
          transport,
          const SecureStaffCredentialStore(
              OsStaffSecureBackend.production()))));
      staffAuth.resume();
    }
  }
  runApp(FoundationApp(controller: controller, staffAuth: staffAuth));
}

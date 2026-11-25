import 'package:flutter/widgets.dart';
import 'core/context.dart';
import 'core/platform_context.dart';
import 'facade/platform_session_facade.dart';
import 'facade/session_facade.dart';
import 'service/platform_session_service.dart';
import 'service/session_service.dart';
import 'ui/app.dart';
import 'ui_service/shell_controller.dart';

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
  final controller = platform
      ? ShellController.platform(
          PlatformSessionService(UnavailablePlatformSession()))
      : ShellController.service(SessionService(UnavailableSession()));
  controller.load();
  runApp(FoundationApp(controller: controller));
}

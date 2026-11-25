import '../core/platform_context.dart';

abstract interface class PlatformSessionFacade {
  Future<PlatformContext?> activePlatformContext();
}

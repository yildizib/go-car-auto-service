import '../core/platform_context.dart';
import '../facade/platform_session_facade.dart';

class PlatformSessionService {
  const PlatformSessionService(this._session);
  final PlatformSessionFacade _session;
  Future<PlatformContext?> activePlatformContext() =>
      _session.activePlatformContext();
}

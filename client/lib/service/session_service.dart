import '../core/context.dart';
import '../facade/session_facade.dart';

class SessionService {
  const SessionService(this._session);
  final SessionFacade _session;
  Future<ActiveContext?> activeContext() => _session.activeContext();
}

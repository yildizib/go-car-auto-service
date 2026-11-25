import '../core/context.dart';

abstract interface class SessionFacade {
  Future<ActiveContext?> activeContext();
}

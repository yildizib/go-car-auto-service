import 'package:flutter/foundation.dart';
import '../service/platform_session_service.dart';
import '../service/session_service.dart';

enum ShellState { loading, signedOut, ready, empty, error, forbidden }

class ShellController extends ChangeNotifier {
  ShellController.service(SessionService session)
      : _session = session,
        _platformSession = null;
  ShellController.platform(PlatformSessionService session)
      : _platformSession = session,
        _session = null;

  final SessionService? _session;
  final PlatformSessionService? _platformSession;
  bool get isPlatform => _platformSession != null;
  bool hasSession = false;
  ShellState state = ShellState.loading;
  String? tenant;
  String? location;

  void applyStaffSelection(String tenantName, String locationName) {
    if (isPlatform) return;
    tenant = tenantName;
    location = locationName;
    hasSession = true;
    state = ShellState.ready;
    notifyListeners();
  }

  void clearStaffSelection() {
    if (isPlatform) return;
    tenant = null;
    location = null;
    hasSession = false;
    state = ShellState.signedOut;
    notifyListeners();
  }

  Future<void> load() async {
    state = ShellState.loading;
    notifyListeners();
    try {
      if (isPlatform) {
        final context = await _platformSession!.activePlatformContext();
        hasSession = context != null;
        state = hasSession ? ShellState.ready : ShellState.signedOut;
      } else {
        final context = await _session!.activeContext();
        hasSession = context != null;
        if (context == null) {
          tenant = null;
          location = null;
          state = ShellState.signedOut;
        } else {
          tenant = context.tenant;
          location = context.location;
          state = ShellState.ready;
        }
      }
    } catch (_) {
      hasSession = false;
      tenant = null;
      location = null;
      state = ShellState.error;
    }
    notifyListeners();
  }
}

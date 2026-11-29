import 'package:flutter/foundation.dart';

import '../service/tenant_users_service.dart';
import 'staff_auth_controller.dart';
import 'staff_context_controller.dart';

enum TenantUsersProblem {
  forbidden,
  conflict,
  loadUsers,
  loadMembership,
  invalidLogin,
  userCreated,
  createFailed,
  passwordIssued,
  resetFailed,
  assignmentFailed,
  invalidName,
  membershipSaved,
  saveFailed,
}

class TenantUsersControllerFactory {
  const TenantUsersControllerFactory(this.service, this.context, this.auth,
      {this.onAccessChanged});
  final TenantUsersService service;
  final StaffContextController context;
  final StaffAuthController auth;
  final Future<void> Function()? onAccessChanged;
  TenantUsersController create() =>
      TenantUsersController(service, context, auth,
          onAccessChanged: onAccessChanged);
}

class TenantUsersController extends ChangeNotifier {
  TenantUsersController(this._service, this._context, this._auth,
      {this.onAccessChanged}) {
    _selection = _context.selection;
    _context.addListener(_contextChanged);
    _auth.addListener(_authChanged);
  }
  final TenantUsersService _service;
  final StaffContextController _context;
  final StaffAuthController _auth;
  final Future<void> Function()? onAccessChanged;
  Object? _selection;
  int contextRevision = 0;
  bool _disposed = false;
  bool busy = false;
  bool get loading => busy;
  bool get contextReady =>
      _context.selection != null && _auth.state == StaffAuthView.ready;
  String get tenantName => contextReady ? _context.selection!.tenant.name : '—';
  String get locationName =>
      contextReady ? _context.selection!.location.name : '—';
  List<TenantUserView> users = [];
  TenantUserDetailView? detail;
  Map<String, List<Map<String, String>>> options = {
    'roles': [],
    'locations': []
  };
  int offset = 0;
  TenantUsersProblem? error;

  void _contextChanged() {
    if (identical(_selection, _context.selection)) return;
    _selection = _context.selection;
    _clear();
  }

  void _authChanged() {
    if (_auth.state != StaffAuthView.ready) _clear();
  }

  void _clear() {
    contextRevision++;
    users = [];
    detail = null;
    options = {'roles': [], 'locations': []};
    offset = 0;
    busy = false;
    error = null;
    notifyListeners();
  }

  @override
  void dispose() {
    _disposed = true;
    contextRevision++;
    _context.removeListener(_contextChanged);
    _auth.removeListener(_authChanged);
    super.dispose();
  }

  bool _valid(int revision, Object selection) =>
      !_disposed &&
      revision == contextRevision &&
      identical(selection, _context.selection) &&
      _auth.state == StaffAuthView.ready;

  Future<T?> _run<T>(
    Future<T> Function(String tenant, String location, bool Function() valid)
        work,
    TenantUsersProblem failure,
  ) async {
    final selection = _context.selection;
    if (_disposed ||
        busy ||
        selection == null ||
        _auth.state != StaffAuthView.ready) {
      return null;
    }
    final revision = contextRevision;
    bool valid() => _valid(revision, selection);
    busy = true;
    error = null;
    notifyListeners();
    try {
      final result =
          await work(selection.tenant.id, selection.location.id, valid);
      return valid() ? result : null;
    } catch (e) {
      if (valid()) {
        error = e is TenantUsersException && e.statusCode == 403
            ? TenantUsersProblem.forbidden
            : e is TenantUsersException && e.statusCode == 409
                ? TenantUsersProblem.conflict
                : failure;
      }
      return null;
    } finally {
      if (valid()) {
        busy = false;
        notifyListeners();
      }
    }
  }

  Future<void> load() async {
    await _loadPage(offset);
  }

  Future<void> _loadPage(int next) async {
    await _run<bool>((tenant, location, valid) async {
      final result = await _service.list(tenant, location, next);
      if (valid()) {
        users = result;
        offset = next;
      }
      return true;
    }, TenantUsersProblem.loadUsers);
  }

  Future<void> page(int direction) async {
    final next = offset + direction * 25;
    if (busy ||
        next < 0 ||
        next > 1000000 ||
        (direction > 0 && users.length < 25)) {
      return;
    }
    await _loadPage(next);
  }

  Future<bool> select(int index) async {
    if (busy || index < 0 || index >= users.length) return false;
    final id = users[index].id;
    detail = null;
    options = {'roles': [], 'locations': []};
    return await _run<bool>((tenant, location, valid) async {
          final selected = await _service.detail(tenant, location, id);
          if (!valid()) return false;
          final available = await _service.options(tenant, location);
          if (!valid()) return false;
          detail = selected;
          options = available;
          return true;
        }, TenantUsersProblem.loadMembership) ??
        false;
  }

  Future<String?> create(String login, String name) async {
    if (busy) return null;
    if (login.trim() != login ||
        login.isEmpty ||
        login.length > 128 ||
        name.trim() != name ||
        name.isEmpty ||
        name.length > 200) {
      error = TenantUsersProblem.invalidLogin;
      notifyListeners();
      return null;
    }
    return _run<String>((tenant, location, valid) async {
      final password = await _service.create(tenant, location, login, name);
      if (!valid()) return password;
      try {
        final result = await _service.list(tenant, location, offset);
        if (valid()) users = result;
      } catch (_) {
        if (valid()) error = TenantUsersProblem.userCreated;
      }
      return password;
    }, TenantUsersProblem.createFailed);
  }

  Future<String?> reset() async {
    final selected = detail;
    if (selected == null || busy) return null;
    return _run<String>((tenant, location, valid) async {
      late final String password;
      try {
        password = await _service.reset(tenant, location, selected.user);
      } catch (_) {
        if (valid()) detail = null;
        rethrow;
      }
      if (!valid()) return password;
      try {
        final updated =
            await _service.detail(tenant, location, selected.user.id);
        if (!valid()) return password;
        detail = updated;
        final result = await _service.list(tenant, location, offset);
        if (valid()) users = result;
      } catch (_) {
        if (valid()) {
          detail = null;
          error = TenantUsersProblem.passwordIssued;
        }
      }
      return password;
    }, TenantUsersProblem.resetFailed);
  }

  Future<bool> assign(String kind, String target, bool granted) async {
    final selected = detail;
    if (busy ||
        selected == null ||
        !RegExp(r'^[1-9][0-9]*$').hasMatch(target)) {
      return false;
    }
    return await _run<bool>((tenant, location, valid) async {
          try {
            await _service.assign(
                tenant, location, selected.user, kind, target, granted);
          } catch (_) {
            if (valid()) detail = null;
            rethrow;
          }
          if (!valid()) return false;
          if (onAccessChanged != null) {
            await onAccessChanged!();
            return true;
          }
          // Disable further mutations until the new version has been read.
          detail = null;
          final updated =
              await _service.detail(tenant, location, selected.user.id);
          if (!valid()) return false;
          detail = updated;
          final result = await _service.list(tenant, location, offset);
          if (valid()) users = result;
          return true;
        }, TenantUsersProblem.assignmentFailed) ??
        false;
  }

  Future<bool> save(int index, String name, String status) async {
    if (busy || index < 0 || index >= users.length) return false;
    final listed = users[index];
    final selected = detail?.user;
    if (selected == null || selected.id != listed.id) return false;
    if (name.trim() != name || name.isEmpty || name.length > 200) {
      error = TenantUsersProblem.invalidName;
      notifyListeners();
      return false;
    }
    return await _run<bool>((tenant, location, valid) async {
          try {
            await _service.update(tenant, location, selected, name, status);
          } catch (_) {
            if (valid()) detail = null;
            rethrow;
          }
          if (!valid()) return false;
          if (onAccessChanged != null) {
            await onAccessChanged!();
            return true;
          }
          detail = null;
          try {
            final result = await _service.list(tenant, location, offset);
            if (valid()) users = result;
          } catch (_) {
            if (valid()) error = TenantUsersProblem.membershipSaved;
          }
          return true;
        }, TenantUsersProblem.saveFailed) ??
        false;
  }
}

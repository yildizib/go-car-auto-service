import 'dart:async';
import 'package:flutter/foundation.dart';
import '../service/platform_support_service.dart';

class PlatformSupportController extends ChangeNotifier {
  PlatformSupportController(this._service, {required this.onSessionExpired});
  final PlatformSupportService _service;
  final Future<void> Function() onSessionExpired;
  List<PlatformTenant> tenants = [];
  List<SupportSession> sessions = [];
  SupportSession? selected;
  PlatformTenant? summary;
  String? tenantId, error;
  int tenantOffset = 0, offset = 0, _generation = 0;
  bool loading = false;
  bool _disposed = false;
  int get generation => _generation;
  Timer? _expiry;
  void clear({bool notify = true}) {
    _generation++;
    _expiry?.cancel();
    tenants = [];
    sessions = [];
    selected = null;
    summary = null;
    tenantId = null;
    tenantOffset = 0;
    offset = 0;
    error = null;
    loading = false;
    if (notify) notifyListeners();
  }

  void chooseTenant(String? id) {
    _generation++;
    _expiry?.cancel();
    tenantId = id;
    offset = 0;
    sessions = [];
    selected = null;
    summary = null;
    error = null;
    loading = false;
    notifyListeners();
  }

  void chooseSession(SupportSession session) {
    _generation++;
    _expiry?.cancel();
    selected = session;
    summary = null;
    error = null;
    loading = false;
    _watchExpiry(session);
    notifyListeners();
  }

  void _watchExpiry(SupportSession session) {
    _expiry?.cancel();
    final remaining = session.expiresAt.difference(DateTime.now().toUtc());
    if (session.ended || remaining <= Duration.zero) {
      error = 'Support session ended or expired.';
    } else {
      final generation = _generation;
      _expiry = Timer(remaining, () {
        if (_generation != generation) return;
        summary = null;
        error = 'Support session expired.';
        notifyListeners();
      });
    }
  }

  Future<void> _run(Future<void> Function(int) work) async {
    if (_disposed || loading) return;
    final generation = _generation;
    loading = true;
    error = null;
    notifyListeners();
    try {
      await work(generation);
    } on SupportFailure catch (e) {
      if (generation != _generation) return;
      summary = null;
      if (e.statusCode == 401) {
        clear();
        await onSessionExpired();
        return;
      }
      if (e.statusCode == 403 || e.statusCode == 404 || e.statusCode == 409) {
        selected = null;
        _expiry?.cancel();
      }
      error = e.statusCode == 403 ||
              e.statusCode == 404 ||
              e.statusCode == 409 ||
              e.statusCode == 503
          ? 'Support session unavailable, ended, or expired.'
          : 'Request failed. Please try again.';
    } catch (_) {
      if (generation != _generation) return;
      summary = null;
      error = 'Request failed. Check the session list before retrying.';
    } finally {
      if (generation == _generation) {
        loading = false;
        notifyListeners();
      }
    }
  }

  Future<void> loadTenants([int? page]) => _run((generation) async {
        final target = page ?? tenantOffset;
        final result = await _service.tenants(target);
        if (generation == _generation) {
          tenants = result;
          tenantOffset = target;
        }
      });
  Future<void> load([int? page]) => _run((generation) async {
        final target = page ?? offset;
        final result = await _service.list(target, tenantId);
        if (generation == _generation) {
          if (tenantId != null && result.any((s) => s.tenantId != tenantId)) {
            throw const FormatException('Tenant mismatch');
          }
          sessions = result;
          offset = target;
          summary = null;
          selected = null;
          _expiry?.cancel();
        }
      });
  Future<void> open(String reason, int duration) {
    final tenant = tenantId;
    if (tenant == null ||
        reason.trim().isEmpty ||
        duration < 1 ||
        duration > 60) {
      error = 'Select a tenant, enter a reason and choose 1–60 minutes.';
      notifyListeners();
      return Future.value();
    }
    return _run((generation) async {
      final result = await _service.open(tenant, reason.trim(), duration);
      if (generation != _generation) return;
      if (result.tenantId != tenant) {
        throw const FormatException('Tenant mismatch');
      }
      sessions = [result, ...sessions];
      selected = result;
      summary = null;
      _watchExpiry(result);
    });
  }

  Future<void> end() {
    final session = selected;
    if (session == null) return Future.value();
    return _run((generation) async {
      final result = await _service.end(session.id);
      if (generation != _generation) return;
      if (result.id != session.id || result.tenantId != session.tenantId) {
        throw const FormatException('Session mismatch');
      }
      selected = result;
      summary = null;
      _expiry?.cancel();
      sessions = sessions.map((s) => s.id == result.id ? result : s).toList();
    });
  }

  Future<void> readSummary() {
    final session = selected;
    if (session == null || session.ended || session.expired(DateTime.now())) {
      summary = null;
      error = 'Support session ended or expired.';
      notifyListeners();
      return Future.value();
    }
    summary = null;
    return _run((generation) async {
      final result = await _service.summary(session.id);
      if (generation != _generation) return;
      if (result.id != session.tenantId || session.expired(DateTime.now())) {
        throw const FormatException('Unavailable summary');
      }
      summary = result;
    });
  }

  @override
  void dispose() {
    _disposed = true;
    _generation++;
    _expiry?.cancel();
    super.dispose();
  }
}

import 'dart:async';

import 'package:flutter/foundation.dart';

import '../service/tenant_administration_service.dart';
import 'staff_auth_controller.dart';
import 'staff_context_controller.dart';

enum AdministrationProblem {
  unauthorized,
  forbidden,
  conflict,
  notFound,
  other
}

class AdministrationUiException implements Exception {
  const AdministrationUiException(this.problem);
  final AdministrationProblem problem;
}

AdministrationUiException _mapError(TenantAdministrationException error) =>
    AdministrationUiException(switch (error.statusCode) {
      401 => AdministrationProblem.unauthorized,
      403 => AdministrationProblem.forbidden,
      404 => AdministrationProblem.notFound,
      409 => AdministrationProblem.conflict,
      _ => AdministrationProblem.other,
    });

/// Keeps access and responses bound to the current authenticated selection.
class TenantAdministrationController extends ChangeNotifier {
  TenantAdministrationController(this._service, this._context, this._auth) {
    _context.addListener(_selectionChanged);
    _auth.addListener(_selectionChanged);
    _selectionChanged();
  }

  final TenantAdministrationService _service;
  final StaffContextController _context;
  final StaffAuthController _auth;
  Object? _selection;
  int _generation = 0;
  bool _disposed = false;
  bool loading = false;
  int? errorStatus;
  bool error = false;
  Set<String> permissions = {};
  int contextRevision = 0;
  int dataRevision = 0;

  bool allows(String permission) => permissions.contains(permission);

  void _selectionChanged() {
    final selection =
        _auth.state == StaffAuthView.ready ? _context.selection : null;
    if (identical(selection, _selection)) return;
    _selection = selection;
    contextRevision++;
    dataRevision++;
    _generation++;
    permissions = {};
    loading = false;
    error = false;
    errorStatus = null;
    notifyListeners();
    if (selection != null) unawaited(refreshAccess());
  }

  Future<List<Map<String, Object?>>> list(String path) async {
    final items = (await request('GET', path))['items'];
    if (items is! List) throw const FormatException('Invalid list');
    return items.map((item) {
      if (item is! Map) throw const FormatException('Invalid record');
      return Map<String, Object?>.from(item);
    }).toList();
  }

  Future<List<String>> keys(String path) async {
    final items = (await request('GET', path))['items'];
    if (items is! List || items.any((item) => item is! String)) {
      throw const FormatException('Invalid permissions');
    }
    return items.cast<String>().toList();
  }

  Future<Map<String, Object?>> get(String path) => request('GET', path);

  Future<Map<String, Object?>> create(String path, String name) =>
      request('POST', path, {'name': name});

  Future<Map<String, Object?>> updateRecord(
    String path,
    String version,
    String name,
    String status,
  ) =>
      request('PATCH', path, {
        'version': version,
        'name': name,
        'status': status,
      });

  Future<Map<String, Object?>> updateSettings(
    String version,
    String name,
    String locale,
  ) =>
      request('PATCH', '/settings', {
        'version': version,
        'name': name,
        'defaultLocale': locale,
      });

  Future<Map<String, Object?>> setGrant(
    String roleId,
    String key,
    String version,
    bool granted,
  ) =>
      request('PUT', '/roles/$roleId/permissions/${Uri.encodeComponent(key)}', {
        'version': version,
        'granted': granted,
      });

  Future<void> refreshAccess() async {
    final selection = _context.selection;
    if (selection == null || _auth.state != StaffAuthView.ready) return;
    final generation = ++_generation;
    permissions = {};
    loading = true;
    dataRevision++;
    error = false;
    errorStatus = null;
    notifyListeners();
    try {
      final response = await _service.request(
        'GET',
        '/access',
        selection.tenant.id,
        selection.location.id,
      );
      final items = response['items'];
      if (items is! List || items.any((item) => item is! String)) {
        throw const FormatException('Invalid access response');
      }
      if (_disposed || generation != _generation) return;
      permissions = items.cast<String>().toSet();
    } on TenantAdministrationException catch (e) {
      if (_disposed || generation != _generation) return;
      error = true;
      errorStatus = e.statusCode;
    } catch (_) {
      if (_disposed || generation != _generation) return;
      error = true;
    } finally {
      if (!_disposed && generation == _generation) {
        loading = false;
        notifyListeners();
      }
    }
  }

  /// Requests remain server-authorized; stale selections never return data.
  Future<Map<String, Object?>> request(
    String method,
    String path, [
    Map<String, Object?>? body,
  ]) async {
    final selection = _context.selection;
    if (selection == null || _auth.state != StaffAuthView.ready) {
      throw StateError('No active staff selection');
    }
    final generation = _generation;
    Map<String, Object?> response;
    try {
      response = await _service.request(
        method,
        path,
        selection.tenant.id,
        selection.location.id,
        body,
      );
    } on TenantAdministrationException catch (error) {
      if (!_disposed &&
          generation == _generation &&
          (error.statusCode == 401 || error.statusCode == 403)) {
        await refreshAccess();
      }
      throw _mapError(error);
    }
    if (_disposed || generation != _generation) {
      throw StateError('Staff selection changed');
    }
    if (method != 'GET') {
      final revision = contextRevision;
      await _context.revalidate();
      final current = _context.selection;
      if (_disposed ||
          contextRevision != revision + 2 ||
          _auth.state != StaffAuthView.ready ||
          current == null ||
          current.tenant.id != selection.tenant.id ||
          current.location.id != selection.location.id) {
        throw StateError('Staff selection changed during revalidation');
      }
      await refreshAccess();
      if (_disposed ||
          contextRevision != revision + 2 ||
          _auth.state != StaffAuthView.ready) {
        throw StateError('Staff selection changed during access refresh');
      }
    }
    return response;
  }

  @override
  void dispose() {
    _disposed = true;
    _generation++;
    _context.removeListener(_selectionChanged);
    _auth.removeListener(_selectionChanged);
    super.dispose();
  }
}

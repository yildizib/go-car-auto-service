import 'package:flutter/foundation.dart';

import '../service/platform_tenants_service.dart';

class PlatformTenantsController extends ChangeNotifier {
  PlatformTenantsController(this._service, {required this.onSessionExpired});
  final PlatformTenantsService _service;
  final Future<void> Function() onSessionExpired;
  List<PlatformTenant> items = [];
  PlatformTenant? selected;
  String? temporaryPassword;
  bool loading = false;
  int offset = 0;
  String? error;
  int _generation = 0;
  void clear({bool notify = true}) {
    _generation++;
    items = [];
    selected = null;
    offset = 0;
    temporaryPassword = null;
    error = null;
    loading = false;
    if (notify) notifyListeners();
  }

  void acknowledge() {
    temporaryPassword = null;
    notifyListeners();
  }

  Future<void> _run(Future<void> Function(int generation) work) async {
    final generation = _generation;
    loading = true;
    error = null;
    notifyListeners();
    try {
      await work(generation);
    } on PlatformTenantFailure catch (e) {
      if (generation != _generation) return;
      if (e.statusCode == 401) {
        clear();
        await onSessionExpired();
        return;
      }
      error = e.statusCode == 409 ? 'Provisioning conflict' : 'Request failed';
    } catch (_) {
      if (generation != _generation) return;
      error =
          'Request failed. A create may have succeeded; check the list before retrying.';
    } finally {
      if (generation == _generation) {
        loading = false;
        notifyListeners();
      }
    }
  }

  Future<void> load([int? requestedOffset]) => _run((generation) async {
        final target = requestedOffset ?? offset;
        final result = await _service.list(target);
        if (generation == _generation) {
          items = result;
          offset = target;
        }
      });
  Future<void> detail(String id) => _run((generation) async {
        final result = await _service.detail(id);
        if (generation == _generation) selected = result;
      });
  Future<void> create(Map<String, Object?> input) {
    if (loading || temporaryPassword != null) return Future.value();
    return _run((generation) async {
      final result = await _service.create(input);
      if (generation == _generation) {
        selected = result.tenant;
        temporaryPassword = result.temporaryPassword;
      }
    });
  }
}

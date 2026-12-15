import 'package:flutter/foundation.dart';
import '../service/maintenance_operation_service.dart';
import '../service/template_service.dart';
import 'maintenance_operation_controller.dart';
import 'operation_parts_controller.dart';
import 'operation_media_controller.dart';

class MaintenanceChoice {
  const MaintenanceChoice(this.id, this.tr, this.en, this.es, this.suggestAtKm);
  final String id, tr, en, es;
  final int? suggestAtKm;
}

class MaintenancePanelController extends ChangeNotifier {
  MaintenancePanelController(this._service, this._templates, this.tenant,
      this.location, this.visit, this.canCreate,
      {this.canCreateFree = false, this.onSaved, this.createMedia}) {
    _newOperationController();
  }
  final MaintenanceOperationService _service;
  final TemplateService _templates;
  final String tenant, location, visit;
  final bool canCreate, canCreateFree;
  final VoidCallback? onSaved;
  final OperationMediaController Function(String? operation)? createMedia;
  OperationPartsController parts(String id) =>
      OperationPartsController(_service, tenant, location, visit, id,
          onSaved: onSaved);
  bool showFree = false;
  bool photoCreate = false;
  late MaintenanceOperationController operation;
  bool get freeCreateNeedsRefresh =>
      showFree &&
      operation.selectedOperationId == null &&
      operation.reloadRequired;
  List<MaintenanceOperation> operations = [];
  final List<MaintenanceChoice> choices = [];
  bool loading = false,
      loadingChoices = false,
      moreChoices = true,
      denied = false;
  int? error, choiceError;
  int _generation = 0;
  bool _disposed = false;

  void _newOperationController() {
    operation = MaintenanceOperationController(
        _service, tenant, location, visit,
        onSaved: onSaved, onVoided: (id) {
      operations = operations.where((operation) => operation.id != id).toList();
      showFree = false;
    });
    operation.addListener(_changed);
  }

  void _changed() {
    if (_disposed) return;
    if (operation.error == 401 || operation.error == 403) {
      if (!denied) _retireAccess();
    } else {
      final current = operation.detail?.operation;
      if (current != null) {
        final index = operations.indexWhere((item) => item.id == current.id);
        if (index == -1) {
          operations = [...operations, current];
        } else if (operations[index] != current) {
          operations = [...operations]..[index] = current;
        }
      }
    }
    notifyListeners();
  }

  void _retireAccess() {
    denied = true;
    _generation++;
    loading = false;
    loadingChoices = false;
    operations = [];
    choices.clear();
    operation.clearProtectedData();
  }

  void newOperation({bool free = false, bool photo = false}) {
    if (operation.busy ||
        denied ||
        freeCreateNeedsRefresh ||
        !(free ? canCreateFree : canCreate)) {
      return;
    }
    _replaceOperation(free: free, photo: photo);
  }

  void _replaceOperation({required bool free, bool photo = false}) {
    operation.removeListener(_changed);
    operation.dispose();
    showFree = free;
    photoCreate = photo;
    _newOperationController();
    notifyListeners();
  }

  Future<void> selectOperation(MaintenanceOperation selected) async {
    if (operation.busy || denied || _disposed || freeCreateNeedsRefresh) return;
    showFree = selected.isFree;
    photoCreate = false;
    await operation.load(selected.id, kind: selected.kind);
  }

  Future<void> openCreatedPhoto(String id) async {
    if (_disposed || denied || !photoCreate) return;
    photoCreate = false;
    await operation.load(id, kind: 'free');
  }

  void cancelPhoto() {
    if (photoCreate) _replaceOperation(free: false);
  }

  Future<void> refreshAfterFreeCreate() async {
    if (loading || !freeCreateNeedsRefresh) return;
    await loadOperations();
    if (!_disposed &&
        !denied &&
        !loading &&
        error == null &&
        freeCreateNeedsRefresh) {
      _replaceOperation(free: false);
    }
  }

  Future<void> loadOperations() async {
    if (denied || _disposed) return;
    final generation = ++_generation;
    loading = true;
    error = null;
    notifyListeners();
    try {
      final result = await _service.list(tenant, location, visit);
      if (_disposed || generation != _generation) return;
      operations = result
          .where((item) =>
              item.visitId == visit &&
              (item.isFree || item.kind == 'maintenance'))
          .toList();
    } on ApiFailure catch (e) {
      if (_disposed || generation != _generation) return;
      error = e.statusCode;
      if (e.statusCode == 401 || e.statusCode == 403) {
        _retireAccess();
      }
    } on StaffNetworkException {
      if (_disposed || generation != _generation) return;
      error = 0;
    } on StaffProtocolException {
      if (_disposed || generation != _generation) return;
      error = 0;
    } on FormatException {
      if (_disposed || generation != _generation) return;
      error = 401;
      _retireAccess();
    } finally {
      if (!_disposed && generation == _generation) {
        loading = false;
        notifyListeners();
      }
    }
  }

  Future<void> loadChoices() async {
    if (loadingChoices || !moreChoices || denied || !canCreate || _disposed) {
      return;
    }
    final generation = _generation;
    loadingChoices = true;
    choiceError = null;
    notifyListeners();
    try {
      final result = await _templates.request('GET',
          '/published?limit=25&offset=${choices.length}', tenant, location);
      final raw = result['items'];
      if (raw is! List) throw const FormatException('Invalid choices');
      final next = raw.map((value) {
        if (value is! Map) throw const FormatException('Invalid choice');
        final item = Map<String, Object?>.from(value);
        final id = item['id'],
            tr = item['titleTr'],
            en = item['titleEn'],
            es = item['titleEs'],
            km = item['suggestAtKm'];
        if (id is! String ||
            tr is! String ||
            en is! String ||
            es is! String ||
            (km != null && km is! int)) {
          throw const FormatException('Invalid choice');
        }
        return MaintenanceChoice(id, tr, en, es, km as int?);
      }).toList();
      if (_disposed || generation != _generation) return;
      choices.addAll(next);
      moreChoices = next.length == 25;
    } on TemplateException catch (e) {
      if (_disposed || generation != _generation) return;
      choiceError = e.statusCode;
      if (e.statusCode == 401) _retireAccess();
    } on StaffNetworkException {
      if (_disposed || generation != _generation) return;
      choiceError = 0;
    } on StaffProtocolException {
      if (_disposed || generation != _generation) return;
      choiceError = 0;
    } on FormatException {
      if (_disposed || generation != _generation) return;
      choiceError = 0;
    } finally {
      if (!_disposed && generation == _generation) {
        loadingChoices = false;
        notifyListeners();
      }
    }
  }

  @override
  void dispose() {
    _disposed = true;
    _generation++;
    operation.removeListener(_changed);
    operation.dispose();
    super.dispose();
  }
}

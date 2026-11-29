import 'package:flutter/foundation.dart';

import '../service/customer_service.dart';
import '../service/vehicle_service.dart';
import 'staff_context_controller.dart';

enum VehicleError {
  contextRequired,
  forbidden,
  conflict,
  sessionExpired,
  unavailable,
  customerForbidden,
  customersUnavailable,
}

class VehicleController extends ChangeNotifier {
  VehicleController(this._service, this._customers, this._context) {
    _context.addListener(_contextChanged);
  }
  final VehicleService _service;
  final CustomerService _customers;
  final StaffContextController _context;
  bool busy = false;
  VehicleError? error;
  List<Vehicle> items = [], matches = [];
  List<Customer> customers = [];
  Vehicle? selected;
  String? reloadId;
  int offset = 0, contextRevision = 0, _generation = 0;
  String _query = '';
  String get tenantName => _context.selection?.tenant.name ?? '—';
  String get locationName => _context.selection?.location.name ?? '—';
  bool get canNext => items.length == 25 && offset < 1000000;

  void _clearProtected() {
    items = [];
    matches = [];
    customers = [];
    selected = null;
    reloadId = null;
    offset = 0;
    _query = '';
    contextRevision++;
  }

  void clearChoices() {
    _generation++;
    matches = [];
    customers = [];
    error = null;
    busy = false;
    notifyListeners();
  }

  void _contextChanged() {
    _generation++;
    _clearProtected();
    busy = false;
    error = null;
    notifyListeners();
  }

  @override
  void dispose() {
    _generation++;
    _context.removeListener(_contextChanged);
    super.dispose();
  }

  bool _matches(String tenant, String location, int generation) =>
      generation == _generation &&
      _context.selection?.tenant.id == tenant &&
      _context.selection?.location.id == location;

  Future<bool> _run(Future<void> Function(String, String, int) work,
      {String? conflictId}) async {
    final selection = _context.selection;
    if (selection == null) {
      error = VehicleError.contextRequired;
      notifyListeners();
      return false;
    }
    final generation = ++_generation;
    busy = true;
    error = null;
    notifyListeners();
    try {
      await work(selection.tenant.id, selection.location.id, generation);
      return generation == _generation && _context.selection == selection;
    } on VehicleException catch (e) {
      if (generation != _generation) return false;
      if (e.statusCode == 401 || e.statusCode == 403) {
        _clearProtected();
      } else if (e.statusCode == 409 && conflictId != null) {
        selected = null;
        matches = [];
        customers = [];
        reloadId = conflictId;
      }
      error = switch (e.statusCode) {
        403 => VehicleError.forbidden,
        409 => VehicleError.conflict,
        401 => VehicleError.sessionExpired,
        _ => VehicleError.unavailable,
      };
    } on CustomerException catch (e) {
      if (generation != _generation) return false;
      if (e.statusCode == 401 || e.statusCode == 403) _clearProtected();
      error = switch (e.statusCode) {
        401 => VehicleError.sessionExpired,
        403 => VehicleError.customerForbidden,
        _ => VehicleError.customersUnavailable,
      };
    } catch (_) {
      if (generation != _generation) return false;
      error = VehicleError.unavailable;
    } finally {
      if (generation == _generation) {
        busy = false;
        notifyListeners();
      }
    }
    return false;
  }

  Future<void> search(String query) async {
    _query = query;
    await _page(0);
  }

  Future<void> nextPage() async {
    if (canNext) await _page(offset + 25);
  }

  Future<void> previousPage() async {
    if (offset > 0) await _page(offset - 25);
  }

  Future<void> _page(int next) async {
    await _run((tenant, location, generation) async {
      final data = await _service.search(
        tenant,
        location,
        _query,
        offset: next,
      );
      if (_matches(tenant, location, generation)) {
        items = data;
        offset = next;
      }
    });
  }

  Future<void> findMatches(String plate, [String vin = '']) async {
    final queries = {plate.trim(), vin.trim()}..remove('');
    if (queries.isEmpty) {
      _generation++;
      busy = false;
      matches = [];
      notifyListeners();
      return;
    }
    await _run((tenant, location, generation) async {
      final results = await Future.wait(
        queries.map((query) => _service.search(tenant, location, query)),
      );
      if (_matches(tenant, location, generation)) {
        final unique = <String, Vehicle>{};
        for (final group in results) {
          for (final vehicle in group) {
            unique[vehicle.id] = vehicle;
          }
        }
        matches = unique.values.toList(growable: false);
      }
    });
  }

  Future<void> findCustomers(String query) async {
    await _run((tenant, location, generation) async {
      final data = await _customers.search(tenant, location, query);
      if (_matches(tenant, location, generation)) customers = data;
    });
  }

  Future<bool> open(String id) => _run((tenant, location, generation) async {
        final data = await _service.detail(tenant, location, id);
        if (_matches(tenant, location, generation)) {
          selected = data;
          reloadId = null;
        }
      });
  Future<bool> save(
    Map<String, Object?> vehicle,
    String customerId, {
    Vehicle? existing,
  }) {
    if (existing != null &&
        (!identical(existing, selected) ||
            reloadId != null ||
            existing.delivered != false)) {
      return Future.value(false);
    }
    return _run((tenant, location, generation) async {
      final data = await _service.write(
        existing == null ? 'POST' : 'PATCH',
        existing == null
            ? '/api/v1/vehicles'
            : '/api/v1/vehicles/${existing.id}',
        tenant,
        location,
        existing == null
            ? {'vehicle': vehicle, 'customerId': customerId}
            : {'vehicle': vehicle, 'version': existing.version},
      );
      if (!_matches(tenant, location, generation)) return;
      selected = null;
      reloadId = data['id'] as String;
      final detail = await _service.detail(
        tenant,
        location,
        data['id'] as String,
      );
      if (_matches(tenant, location, generation)) {
        selected = detail;
        reloadId = null;
      }
    }, conflictId: existing?.id);
  }

  Future<bool> associate(String customerId) {
    final current = selected;
    if (current == null || current.delivered != false) {
      return Future.value(false);
    }
    return _run((tenant, location, generation) async {
      await _service.write(
        'POST',
        '/api/v1/vehicles/${current.id}/customer',
        tenant,
        location,
        {'version': current.version, 'customerId': customerId},
      );
      if (!_matches(tenant, location, generation)) return;
      selected = null;
      reloadId = current.id;
      final detail = await _service.detail(tenant, location, current.id);
      if (_matches(tenant, location, generation)) {
        selected = detail;
        reloadId = null;
      }
    }, conflictId: current.id);
  }
}

import 'package:flutter/foundation.dart';
import '../service/appointment_service.dart';
import '../service/customer_service.dart';
import '../service/vehicle_service.dart';
import '../service/staff_context_service.dart' show ContextOption;
import 'staff_context_controller.dart';

enum AppointmentError {
  contextRequired,
  sessionExpired,
  forbidden,
  conflict,
  invalid,
  unavailable,
}

class AppointmentController extends ChangeNotifier {
  AppointmentController(
      this._service, this._customers, this._vehicles, this._context) {
    _context.addListener(_changed);
  }
  final AppointmentService _service;
  final CustomerService _customers;
  final VehicleService _vehicles;
  final StaffContextController _context;
  List<Appointment> items = [];
  List<Customer> customers = [];
  List<Vehicle> vehicles = [];
  Appointment? selected;
  AppointmentError? error;
  String? reloadId, filterLocation, from, to;
  int offset = 0, revision = 0, _generation = 0;
  bool busy = false;
  bool mutating = false, _disposed = false;
  String get tenantName => _context.selection?.tenant.name ?? '—';
  String get locationName => _context.selection?.location.name ?? '—';
  String? get activeLocationId => _context.selection?.location.id;
  List<ContextOption> get locations => _context.locations;
  bool get canNext => items.length == 25 && offset < 1000000;

  void _clear() {
    items = [];
    customers = [];
    vehicles = [];
    selected = null;
    reloadId = null;
    filterLocation = null;
    from = null;
    to = null;
    offset = 0;
    revision++;
  }

  void _changed() {
    _generation++;
    _clear();
    busy = false;
    error = null;
    notifyListeners();
  }

  void cancelPending() {
    if (mutating) return;
    _generation++;
    busy = false;
    customers = [];
    vehicles = [];
    notifyListeners();
  }

  @override
  void dispose() {
    _disposed = true;
    _generation++;
    _context.removeListener(_changed);
    super.dispose();
  }

  bool _valid(String t, String l, int generation) =>
      generation == _generation &&
      _context.selection?.tenant.id == t &&
      _context.selection?.location.id == l;
  Future<bool> _run(Future<void> Function(String, String, int) work,
      {String? conflictId, bool mutation = false}) async {
    if (mutating || (mutation && busy)) return false;
    final s = _context.selection;
    if (s == null) {
      error = AppointmentError.contextRequired;
      notifyListeners();
      return false;
    }
    final generation = ++_generation;
    if (mutation) mutating = true;
    busy = true;
    error = null;
    notifyListeners();
    try {
      await work(s.tenant.id, s.location.id, generation);
      return generation == _generation && _context.selection == s;
    } catch (e) {
      if (generation != _generation) return false;
      final status = switch (e) {
        AppointmentException() => e.statusCode,
        CustomerException() => e.statusCode,
        VehicleException() => e.statusCode,
        _ => 0,
      };
      if (status == 401 || status == 403) _clear();
      if (status == 409 && conflictId != null) {
        selected = null;
        customers = [];
        vehicles = [];
        reloadId = conflictId;
      }
      error = switch (status) {
        401 => AppointmentError.sessionExpired,
        403 => AppointmentError.forbidden,
        409 => AppointmentError.conflict,
        400 => AppointmentError.invalid,
        _ => AppointmentError.unavailable,
      };
    } finally {
      if (mutation) mutating = false;
      if (generation == _generation) {
        busy = false;
      }
      if (!_disposed && (generation == _generation || mutation)) {
        notifyListeners();
      }
    }
    return false;
  }

  Future<void> search({String? locationId, String? start, String? end}) async {
    if (mutating) return;
    filterLocation = locationId;
    from = start;
    to = end;
    await _page(0);
  }

  Future<void> nextPage() async {
    if (canNext) await _page(offset + 25);
  }

  Future<void> previousPage() async {
    if (offset > 0) await _page(offset - 25);
  }

  Future<void> refreshList() async {
    if (mutating) return;
    items = [];
    await _page(offset);
  }

  Future<void> _page(int next) async {
    await _run((t, l, g) async {
      final data = await _service.list(t, l,
          locationId: filterLocation, from: from, to: to, offset: next);
      if (_valid(t, l, g)) {
        items = data;
        offset = next;
      }
    });
  }

  Future<bool> open(String id) => _run((t, l, g) async {
        final data = await _service.detail(t, l, id);
        if (_valid(t, l, g)) {
          selected = data;
          reloadId = null;
        }
      });
  Future<void> findCustomers(String query) async {
    await _run((t, l, g) async {
      final data = await _customers.search(t, l, query);
      if (_valid(t, l, g)) customers = data;
    });
  }

  Future<void> findVehicles(String query) async {
    await _run((t, l, g) async {
      final data = await _vehicles.search(t, l, query);
      if (_valid(t, l, g)) vehicles = data;
    });
  }

  Future<bool> save(Map<String, Object?> values, {Appointment? existing}) {
    if (existing != null &&
        (!identical(existing, selected) ||
            existing.status != 'scheduled' ||
            existing.locationId != activeLocationId ||
            reloadId != null)) {
      return Future.value(false);
    }
    return _run((t, l, g) async {
      final data = await _service.write(
          existing == null ? 'POST' : 'PATCH',
          existing == null
              ? '/api/v1/appointments'
              : '/api/v1/appointments/${existing.id}',
          t,
          l,
          existing == null
              ? {'appointment': values}
              : {'version': existing.version, 'appointment': values});
      if (!_valid(t, l, g)) return;
      selected = null;
      reloadId = data['id'] as String;
      final detail = await _service.detail(t, l, reloadId!);
      if (_valid(t, l, g)) {
        selected = detail;
        reloadId = null;
      }
    }, conflictId: existing?.id, mutation: true);
  }

  Future<bool> cancel() {
    final current = selected;
    if (current == null ||
        current.status != 'scheduled' ||
        current.locationId != activeLocationId ||
        reloadId != null) {
      return Future.value(false);
    }
    return _run((t, l, g) async {
      await _service.write('POST', '/api/v1/appointments/${current.id}/cancel',
          t, l, {'version': current.version});
      if (!_valid(t, l, g)) return;
      selected = null;
      reloadId = current.id;
      final detail = await _service.detail(t, l, current.id);
      if (_valid(t, l, g)) {
        selected = detail;
        reloadId = null;
      }
    }, conflictId: current.id, mutation: true);
  }
}

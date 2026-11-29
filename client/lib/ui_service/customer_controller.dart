import 'package:flutter/foundation.dart';

import '../service/customer_service.dart';
import 'staff_context_controller.dart';

enum CustomerError {
  contextRequired,
  forbidden,
  conflict,
  sessionExpired,
  unavailable
}

class CustomerController extends ChangeNotifier {
  CustomerController(this._service, this._context) {
    _context.addListener(_contextChanged);
  }
  final CustomerService _service;
  final StaffContextController _context;
  bool busy = false;
  CustomerError? error;
  List<Customer> items = [], suggestions = [];
  Customer? selected;
  int offset = 0;
  String _query = '';
  int _generation = 0;
  int contextRevision = 0;
  String get tenantName => _context.selection?.tenant.name ?? '—';
  String get locationName => _context.selection?.location.name ?? '—';

  void _contextChanged() {
    contextRevision++;
    _generation++;
    items = [];
    suggestions = [];
    selected = null;
    offset = 0;
    _query = '';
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

  Future<bool> _run(Future<void> Function(String, String, int) work) async {
    final selection = _context.selection;
    if (selection == null) {
      error = CustomerError.contextRequired;
      notifyListeners();
      return false;
    }
    final generation = ++_generation;
    busy = true;
    error = null;
    notifyListeners();
    try {
      await work(selection.tenant.id, selection.location.id, generation);
      if (generation != _generation || _context.selection != selection) {
        return false;
      }
      return true;
    } on CustomerException catch (e) {
      if (generation != _generation) return false;
      error = e.statusCode == 403
          ? CustomerError.forbidden
          : e.statusCode == 409
              ? CustomerError.conflict
              : e.statusCode == 401
                  ? CustomerError.sessionExpired
                  : CustomerError.unavailable;
    } catch (_) {
      if (generation != _generation) return false;
      error = CustomerError.unavailable;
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
    await _loadPage(0);
  }

  Future<void> nextPage() async {
    if (items.length == 25 && offset < 1000000) await _loadPage(offset + 25);
  }

  Future<void> previousPage() async {
    if (offset > 0) await _loadPage(offset - 25);
  }

  Future<void> _loadPage(int nextOffset) async {
    await _run((tenant, location, generation) async {
      final result =
          await _service.search(tenant, location, _query, offset: nextOffset);
      if (_matches(tenant, location, generation)) {
        items = result;
        offset = nextOffset;
      }
    });
  }

  Future<void> findSuggestions(String query) async {
    if (query.trim().isEmpty) {
      suggestions = [];
      notifyListeners();
      return;
    }
    await _run((tenant, location, generation) async {
      final result = await _service.search(
        tenant,
        location,
        query,
        suggestions: true,
      );
      if (_matches(tenant, location, generation)) suggestions = result;
    });
  }

  Future<bool> open(String id) async {
    return _run((tenant, location, generation) async {
      final result = await _service.detail(tenant, location, id);
      if (_matches(tenant, location, generation)) selected = result;
    });
  }

  Future<bool> saveCustomer(
    Map<String, Object?> customer, {
    Map<String, Object?>? contact,
    Customer? existing,
  }) =>
      _run((tenant, location, generation) async {
        final data = existing == null
            ? await _service
                .write('POST', '/api/v1/customers', tenant, location, {
                'customer': customer,
                if (contact != null) 'primaryContact': contact,
              })
            : await _service.write(
                'PATCH',
                '/api/v1/customers/${existing.id}',
                tenant,
                location,
                {'version': existing.version, 'customer': customer},
              );
        if (!_matches(tenant, location, generation)) return;
        final result = await _service.detail(
          tenant,
          location,
          data['id'] as String,
        );
        if (_matches(tenant, location, generation)) selected = result;
      });
  Future<bool> saveContact(
    Map<String, Object?> contact, {
    CustomerContact? existing,
  }) {
    final customer = selected;
    if (customer == null) return Future.value(false);
    return _run((tenant, location, generation) async {
      await _service.write(
        existing == null ? 'POST' : 'PATCH',
        '/api/v1/customers/${customer.id}/contacts${existing == null ? '' : '/${existing.id}'}',
        tenant,
        location,
        existing == null
            ? contact
            : {'version': existing.version, 'contact': contact},
      );
      if (!_matches(tenant, location, generation)) return;
      final result = await _service.detail(tenant, location, customer.id);
      if (_matches(tenant, location, generation)) selected = result;
    });
  }

  bool _matches(String tenant, String location, int generation) =>
      generation == _generation &&
      _context.selection?.tenant.id == tenant &&
      _context.selection?.location.id == location;
}

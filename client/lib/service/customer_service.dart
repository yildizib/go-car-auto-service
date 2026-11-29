import '../core/customer.dart';
import '../core/api_contract.dart';
import '../facade/customer_facade.dart';

export '../core/customer.dart';

class CustomerException implements Exception {
  const CustomerException(this.statusCode);
  final int statusCode;
}

class CustomerService {
  CustomerService(this._facade);
  final CustomerFacade _facade;
  Future<T> _run<T>(Future<T> Function() action) async {
    try {
      return await action();
    } on ApiFailure catch (error) {
      throw CustomerException(error.statusCode);
    }
  }

  Future<List<Customer>> search(
    String tenant,
    String location,
    String query, {
    bool suggestions = false,
    int offset = 0,
  }) =>
      _run(() => _facade.search(tenant, location, query,
          suggestions: suggestions, offset: offset));
  Future<Customer> detail(String tenant, String location, String id) =>
      _run(() => _facade.detail(tenant, location, id));
  Future<Map<String, Object?>> write(
    String method,
    String path,
    String tenant,
    String location,
    Map<String, Object?> body,
  ) =>
      _run(() => _facade.request(method, path, tenant, location, body: body));
}

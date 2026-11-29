import '../core/api_contract.dart';
import '../core/staff_auth.dart';
import '../facade/staff_context_facade.dart';

class ContextOption {
  const ContextOption(this.id, this.name);
  final String id;
  final String name;
}

class ContextSelection {
  const ContextSelection(this.tenant, this.location);
  final ContextOption tenant;
  final ContextOption location;
}

enum ContextProblem { unauthorized, forbidden, network, error }

class ContextException implements Exception {
  const ContextException(this.problem);
  final ContextProblem problem;
}

class StaffContextService {
  const StaffContextService(this._facade);
  final StaffContextFacade _facade;
  Future<T> _run<T>(Future<T> Function() action) async {
    try {
      return await action();
    } on ApiFailure catch (e) {
      if (e.isUnauthorized) {
        throw const ContextException(ContextProblem.unauthorized);
      }
      if (e.isForbidden) throw const ContextException(ContextProblem.forbidden);
      throw const ContextException(ContextProblem.error);
    } on StaffNetworkException {
      throw const ContextException(ContextProblem.network);
    } catch (_) {
      throw const ContextException(ContextProblem.error);
    }
  }

  Future<List<ContextOption>> tenants() =>
      _run(() async => (await _facade.tenants())
          .map((x) => ContextOption(x.id, x.name))
          .toList(growable: false));
  Future<List<ContextOption>> locations(String tenant) =>
      _run(() async => (await _facade.locations(tenant))
          .map((x) => ContextOption(x.id, x.name))
          .toList(growable: false));
  Future<ContextSelection> select(String tenant, String location) =>
      _run(() async {
        final x = await _facade.select(tenant, location);
        return ContextSelection(ContextOption(x.tenant.id, x.tenant.name),
            ContextOption(x.location.id, x.location.name));
      });
}

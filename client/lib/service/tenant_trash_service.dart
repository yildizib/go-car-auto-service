import '../core/api_contract.dart';
import '../core/staff_auth.dart';
import '../core/tenant_trash.dart';
import '../facade/tenant_trash_facade.dart';
import 'staff_context_service.dart';

export '../core/tenant_trash.dart';

enum TrashProblem { forbidden, conflict, missing, failed }

class TrashServiceException implements Exception {
  const TrashServiceException(this.problem);
  final TrashProblem problem;
}

class TenantTrashService {
  TenantTrashService(this._facade);
  final TenantTrashFacade _facade;

  Future<List<TrashEntry>> list(
    TrashKind kind,
    ContextSelection selection,
    int offset,
  ) =>
      _read(() async {
        final data = await _facade.request(
          kind,
          selection.tenant.id,
          selection.location.id,
          offset: offset,
        );
        return (data['items'] as List)
            .map((item) => TrashEntry(Map<String, Object?>.from(item as Map)))
            .toList();
      });

  Future<TrashEntry> detail(
    TrashKind kind,
    ContextSelection selection,
    String id,
  ) =>
      _read(() async => TrashEntry(
            await _facade.request(
              kind,
              selection.tenant.id,
              selection.location.id,
              id: id,
            ),
          ));

  Future<void> restore(
    TrashKind kind,
    ContextSelection selection,
    TrashEntry entry,
  ) =>
      _read(() async {
        await _facade.request(
          kind,
          selection.tenant.id,
          selection.location.id,
          id: entry.id,
          version: entry.version,
        );
      });

  Future<T> _read<T>(Future<T> Function() work) async {
    try {
      return await work();
    } on ApiFailure catch (error) {
      throw TrashServiceException(switch (error.statusCode) {
        401 || 403 => TrashProblem.forbidden,
        404 => TrashProblem.missing,
        409 => TrashProblem.conflict,
        _ => TrashProblem.failed,
      });
    } on StaffNetworkException {
      throw const TrashServiceException(TrashProblem.failed);
    } on StaffProtocolException {
      throw const TrashServiceException(TrashProblem.failed);
    } on FormatException {
      throw const TrashServiceException(TrashProblem.failed);
    } on TypeError {
      throw const TrashServiceException(TrashProblem.failed);
    }
  }
}

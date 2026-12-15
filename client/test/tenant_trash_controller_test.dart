import 'dart:async';

import 'package:flutter_test/flutter_test.dart';
import 'package:go_electric_client/service/staff_context_service.dart';
import 'package:go_electric_client/service/tenant_trash_service.dart';
import 'package:go_electric_client/ui_service/tenant_trash_controller.dart';

import 'audit_controller_test.dart' show TestContext;

const _north = ContextSelection(
  ContextOption('1', 'Garage'),
  ContextOption('2', 'North'),
);
const _south = ContextSelection(
  ContextOption('1', 'Garage'),
  ContextOption('3', 'South'),
);

TrashEntry _entry(String version) => TrashEntry({
      'id': '9007199254740993',
      'version': version,
      'deletedBy': '9',
      'deletedAt': '2026-12-15T12:34:56.123456Z',
    });

class _TrashService implements TenantTrashService {
  var row = _entry('2');
  final restored = <String>[];
  Completer<List<TrashEntry>>? pendingList;

  @override
  Future<List<TrashEntry>> list(
    TrashKind kind,
    ContextSelection selection,
    int offset,
  ) async {
    final pending = pendingList;
    return pending == null ? [row] : await pending.future;
  }

  @override
  Future<TrashEntry> detail(
    TrashKind kind,
    ContextSelection selection,
    String id,
  ) async =>
      row;

  @override
  Future<void> restore(
    TrashKind kind,
    ContextSelection selection,
    TrashEntry entry,
  ) async {
    restored.add(entry.version);
    throw const TrashServiceException(TrashProblem.conflict);
  }
}

void main() {
  test('restore conflict discards detail and cannot replay the stale version',
      () async {
    final context = TestContext()..select(_north);
    final service = _TrashService();
    final controller = TenantTrashController(service, context);
    addTearDown(context.dispose);
    addTearDown(controller.dispose);

    await controller.list(TrashKind.roles);
    final id = controller.items.single.id;
    await controller.inspect(TrashKind.roles, id);
    await controller.restore();
    expect(controller.problem, TrashProblem.conflict);
    expect(controller.detail, isNull);
    await controller.restore();
    expect(service.restored, ['2']);

    service.row = _entry('3');
    await controller.list(TrashKind.roles);
    await controller.inspect(TrashKind.roles, id);
    await controller.restore();
    expect(service.restored, ['2', '3']);
  });

  test('switching location clears the filter and drops late rows', () async {
    final context = TestContext()..select(_north);
    final service = _TrashService()
      ..pendingList = Completer<List<TrashEntry>>();
    final controller = TenantTrashController(service, context);
    addTearDown(context.dispose);
    addTearDown(controller.dispose);

    final pending = controller.list(TrashKind.parts);
    context.select(_south);
    service.pendingList!.complete([service.row]);
    await pending;
    expect(controller.kind, isNull);
    expect(controller.items, isEmpty);
    expect(controller.loading, isFalse);
  });
}

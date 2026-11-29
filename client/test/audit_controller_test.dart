import 'dart:async';
import 'package:flutter/foundation.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_electric_client/service/audit_service.dart';
import 'package:go_electric_client/service/staff_context_service.dart';
import 'package:go_electric_client/ui_service/audit_controller.dart';
import 'package:go_electric_client/ui_service/staff_context_controller.dart';

class TestContext extends ChangeNotifier implements StaffContextController {
  @override
  ContextSelection? selection;
  void select(ContextSelection? value) {
    selection = value;
    notifyListeners();
  }

  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

class TestAuditService implements AuditService {
  final pending = <Completer<Map<String, Object?>>>[];
  @override
  Future<Map<String, Object?>> get(
      String path, String tenant, String location) {
    final result = Completer<Map<String, Object?>>();
    pending.add(result);
    return result.future;
  }
}

void main() {
  test('context reset clears state and fences late data and errors', () async {
    final context = TestContext();
    context.select(const ContextSelection(
        ContextOption('1', 'One'), ContextOption('2', 'North')));
    final service = TestAuditService();
    final controller = AuditController(service, context);
    final old = controller.list(query: {'reason': 'private'});
    context.select(const ContextSelection(
        ContextOption('1', 'One'), ContextOption('3', 'South')));
    expect(controller.filters, isEmpty);
    final current = controller.list();
    service.pending[1].complete({
      'items': [
        {'id': 'new'}
      ]
    });
    await current;
    service.pending[0].completeError(const AuditException(403));
    await old;
    expect(controller.items.single['id'], 'new');
    expect(controller.error, isNull);
    final late = controller.show('9');
    context.select(null);
    service.pending[2].complete({'id': 'old'});
    await late;
    expect(controller.detail, isNull);
    expect(controller.items, isEmpty);
    controller.dispose();
    context.dispose();
  });
}

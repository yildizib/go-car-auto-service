import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:go_electric_client/ui/audit_screen.dart';
import 'package:go_electric_client/ui_service/audit_controller.dart';
import 'package:go_electric_client/ui_service/shell_controller.dart';

class AuditShell extends ChangeNotifier implements ShellController {
  @override
  bool get isPlatform => false;
  @override
  bool get hasSession => true;
  @override
  ShellState get state => ShellState.ready;
  @override
  String? get tenant => 'Garage';
  @override
  String? get location => 'North';
  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

class FakeAudit extends ChangeNotifier implements AuditController {
  @override
  int contextRevision = 0;
  @override
  bool loading = false;
  @override
  String? error;
  @override
  int offset = 0;
  @override
  Map<String, String> filters = {};
  @override
  Map<String, Object?>? detail;
  @override
  List<Map<String, Object?>> items = [
    {
      'id': '7',
      'action': 'update',
      'subjectType': 'customer',
      'subjectId': '3',
      'actorName': 'Admin',
      'createdAt': '2026-01-01T00:00:00Z'
    }
  ];
  @override
  Future<void> list({Map<String, String>? query, int page = 0}) async {
    filters = query ?? filters;
    offset = page;
    detail = null;
    notifyListeners();
  }

  @override
  Future<void> show(String id) async {
    detail = {...items.first, 'requestId': 'request'};
    notifyListeners();
  }

  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

void main() {
  testWidgets(
      'mounted audit screen clears unsubmitted filters on context change',
      (tester) async {
    final audit = FakeAudit();
    await tester.pumpWidget(
        MaterialApp(home: AuditScreen(controller: audit, shell: AuditShell())));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Filters'));
    await tester.pumpAndSettle();
    final actor = find.widgetWithText(TextField, 'Actor ID');
    await tester.enterText(actor, 'private');
    audit.contextRevision++;
    audit.notifyListeners();
    await tester.pump();
    expect(tester.widget<TextField>(actor).controller!.text, isEmpty);
  });
  testWidgets('audit list and detail keep selected context header',
      (tester) async {
    final audit = FakeAudit();
    await tester.pumpWidget(
        MaterialApp(home: AuditScreen(controller: audit, shell: AuditShell())));
    await tester.pumpAndSettle();
    expect(find.text('Tenant: Garage'), findsOneWidget);
    expect(find.text('Location: North'), findsOneWidget);
    await tester.tap(find.text('Update (update) — Customer (customer) #3'));
    await tester.pumpAndSettle();
    expect(find.text('Request ID: request'), findsOneWidget);
    expect(find.text('Tenant: Garage'), findsOneWidget);
  });

  testWidgets('audit pagination stops at the maximum API offset',
      (tester) async {
    final audit = FakeAudit();
    audit.items = List.generate(25, (_) => Map.of(audit.items.first));
    await tester.pumpWidget(
        MaterialApp(home: AuditScreen(controller: audit, shell: AuditShell())));
    await tester.pumpAndSettle();
    await audit.list(page: 1000000);
    await tester.pumpAndSettle();
    await tester.scrollUntilVisible(find.text('Next'), 300);
    expect(
      tester
          .widget<TextButton>(find.widgetWithText(TextButton, 'Next'))
          .onPressed,
      isNull,
    );
  });

  for (final (language, filters, title, label, requestLabel) in [
    (
      'tr',
      'Filtreler',
      'Güncelleme (update) — Müşteri (customer) #3',
      'İşlemi yapanın kimliği',
      'İstek kimliği'
    ),
    (
      'es',
      'Filtros',
      'Actualización (update) — Cliente (customer) #3',
      'ID del actor',
      'ID de solicitud'
    ),
  ]) {
    testWidgets('audit inspection uses $language and preserves event values',
        (tester) async {
      final audit = FakeAudit();
      await tester.pumpWidget(MaterialApp(
        locale: Locale(language),
        supportedLocales: const [Locale('en'), Locale('tr'), Locale('es')],
        localizationsDelegates: GlobalMaterialLocalizations.delegates,
        home: AuditScreen(controller: audit, shell: AuditShell()),
      ));
      await tester.pumpAndSettle();
      expect(find.text(title), findsOneWidget);
      expect(find.textContaining('Admin'), findsOneWidget);
      await tester.tap(find.text(filters));
      await tester.pumpAndSettle();
      final actor = find.widgetWithText(TextField, label);
      await tester.enterText(actor, '42');
      await tester.tap(find.text(filters));
      await tester.pumpAndSettle();
      await tester.tap(find.text(title));
      await tester.pumpAndSettle();
      expect(find.text('$requestLabel: request'), findsOneWidget);
    });
  }
}

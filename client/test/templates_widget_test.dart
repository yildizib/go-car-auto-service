import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:go_electric_client/ui/templates.dart';
import 'package:go_electric_client/ui_service/template_controller.dart';
import 'package:go_electric_client/ui_service/shell_controller.dart';

class FakeShell extends ChangeNotifier implements ShellController {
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

class FakeTemplates extends ChangeNotifier implements TemplateController {
  @override
  bool loading = false;
  @override
  String? error;
  @override
  int templateOffset = 0;
  @override
  int revisionOffset = 0;
  @override
  List<Map<String, Object?>> templates = [
    {'id': '1', 'version': '1', 'code': 'SERVICE'}
  ];
  @override
  List<Map<String, Object?>> revisions = [
    {
      'id': '2',
      'titleTr': 'Bakım',
      'titleEn': 'Service',
      'titleEs': 'Servicio',
      'revisionNo': 1,
      'status': 'draft'
    }
  ];
  @override
  Map<String, Object?>? detail = {
    'revision': {
      'id': '2',
      'version': '1',
      'titleTr': 'Bakım',
      'titleEn': 'Service',
      'titleEs': 'Servicio',
      'revisionNo': 1,
      'status': 'draft',
      'suggestAtKm': 5000
    },
    'items': [
      {'labelTr': 'Fren', 'labelEn': 'Brake', 'labelEs': 'Freno'},
      {'labelTr': 'Lastik', 'labelEn': 'Tyre', 'labelEs': 'Neumático'}
    ],
    'publishedAt': null,
  };
  Map<String, Object?>? saved;
  String? transitionAction;
  @override
  Future<bool> list({int offset = 0}) async {
    templateOffset = offset;
    notifyListeners();
    return true;
  }

  @override
  Future<bool> listRevisions(String id, {int offset = 0}) async {
    revisionOffset = offset;
    notifyListeners();
    return true;
  }

  @override
  Future<bool> show(String id) async {
    notifyListeners();
    return true;
  }

  @override
  Future<bool> edit(String id, Map<String, Object?> body) async {
    saved = body;
    error = 'Conflict: reload before saving.';
    notifyListeners();
    return false;
  }

  @override
  Future<bool> transition(String id, String version, String action) async {
    transitionAction = action;
    return true;
  }

  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

Future<void> openRevision(WidgetTester tester) async {
  await tester.tap(find.text('SERVICE'));
  await tester.pumpAndSettle();
  await tester.tap(find.text('Service — revision 1'));
  await tester.pumpAndSettle();
}

void main() {
  for (final (language, title, item, editor) in [
    ('tr', 'Bakım — revizyon 1', 'Fren', 'Taslağı düzenle'),
    ('es', 'Servicio — revisión 1', 'Freno', 'Editar borrador'),
  ]) {
    testWidgets('template content follows the $language locale',
        (tester) async {
      final fake = FakeTemplates();
      await tester.pumpWidget(MaterialApp(
        locale: Locale(language),
        supportedLocales: const [Locale('en'), Locale('tr'), Locale('es')],
        localizationsDelegates: GlobalMaterialLocalizations.delegates,
        home: TemplateScreen(controller: fake, shell: FakeShell()),
      ));
      await tester.pumpAndSettle();
      await tester.tap(find.text('SERVICE'));
      await tester.pumpAndSettle();
      await tester.tap(find.text(title));
      await tester.pumpAndSettle();
      expect(find.text(item), findsOneWidget);
      await tester.ensureVisible(find.text(editor));
      expect(find.text(editor), findsOneWidget);
    });
  }

  testWidgets('template list advances and returns through bounded pages',
      (tester) async {
    final fake = FakeTemplates();
    fake.templates = List.generate(
        25, (i) => {'id': '${i + 1}', 'version': '1', 'code': 'T$i'});
    await tester.pumpWidget(MaterialApp(
        home: TemplateScreen(controller: fake, shell: FakeShell())));
    await tester.pumpAndSettle();
    await tester.scrollUntilVisible(find.text('Next page'), 300,
        scrollable: find.byType(Scrollable).last);
    await tester.tap(find.text('Next page'));
    await tester.pumpAndSettle();
    expect(fake.templateOffset, 25);
    await tester.tap(find.text('Previous page'));
    await tester.pumpAndSettle();
    expect(fake.templateOffset, 0);
  });
  testWidgets('editor preserves all languages, ordering, and conflict',
      (tester) async {
    final fake = FakeTemplates();
    await tester.pumpWidget(MaterialApp(
        home: TemplateScreen(controller: fake, shell: FakeShell())));
    await tester.pumpAndSettle();
    expect(find.text('Tenant: Garage'), findsOneWidget);
    expect(find.text('Location: North'), findsOneWidget);
    await openRevision(tester);
    expect(find.text('Tenant: Garage'), findsOneWidget);
    expect(find.text('Location: North'), findsOneWidget);
    await tester.ensureVisible(find.text('Edit draft'));
    await tester.tap(find.text('Edit draft'));
    await tester.pumpAndSettle();
    expect(find.text('Tenant: Garage'), findsOneWidget);
    expect(find.text('Location: North'), findsOneWidget);
    expect(find.text('Bakım'), findsOneWidget);
    expect(find.text('Servicio'), findsOneWidget);
    await tester.scrollUntilVisible(find.text('Item 2'), 200,
        scrollable: find
            .descendant(
                of: find.byType(ListView).last,
                matching: find.byType(Scrollable))
            .first);
    final secondItem = find
        .ancestor(
          of: find.text('Item 2'),
          matching: find.byType(Wrap),
        )
        .first;
    await tester.tap(find.descendant(
        of: secondItem, matching: find.byIcon(Icons.arrow_upward)));
    await tester.pumpAndSettle();
    await tester.scrollUntilVisible(find.text('Save draft'), 300,
        scrollable: find
            .descendant(
                of: find.byType(ListView).last,
                matching: find.byType(Scrollable))
            .first);
    await tester.tap(find.text('Save draft'));
    await tester.pumpAndSettle();
    expect(fake.saved!['title'],
        {'tr': 'Bakım', 'en': 'Service', 'es': 'Servicio'});
    expect((fake.saved!['items'] as List).first,
        {'tr': 'Lastik', 'en': 'Tyre', 'es': 'Neumático'});
    await tester.drag(find.byType(ListView).last, const Offset(0, 2000));
    await tester.pumpAndSettle();
    expect(find.text('Conflict: reload before saving.'), findsOneWidget);
  });

  testWidgets('published revisions are locked and confirmation is required',
      (tester) async {
    final fake = FakeTemplates();
    await tester.pumpWidget(MaterialApp(
        home: TemplateScreen(controller: fake, shell: FakeShell())));
    await tester.pumpAndSettle();
    await openRevision(tester);
    await tester.ensureVisible(find.text('Publish'));
    await tester.tap(find.text('Publish'));
    await tester.pumpAndSettle();
    expect(find.text('Publish revision?'), findsOneWidget);
    await tester.tap(find.text('Cancel'));
    await tester.pumpAndSettle();
    expect(fake.transitionAction, isNull);
    (fake.detail!['revision'] as Map)['status'] = 'published';
    fake.notifyListeners();
    await tester.pumpAndSettle();
    expect(find.text('Published — locked'), findsOneWidget);
    expect(find.text('Edit draft'), findsNothing);
    expect(find.text('Publish'), findsNothing);
  });
}

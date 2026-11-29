import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:go_electric_client/service/customer_service.dart';
import 'package:go_electric_client/service/staff_context_service.dart';
import 'package:go_electric_client/ui/customer_screen.dart';
import 'package:go_electric_client/ui_service/customer_controller.dart';
import 'package:go_electric_client/ui_service/staff_context_controller.dart';

class CustomerFixture implements CustomerService {
  @override
  Future<List<Customer>> search(String tenant, String location, String query,
          {bool suggestions = false, int offset = 0}) async =>
      [
        Customer.fromJson({
          'id': '1',
          'version': '1',
          'kind': 'person',
          'firstName': 'İpek',
          'lastName': 'García',
          'phone': '123',
          'status': 'active',
        })
      ];
  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

class ContextFixture implements StaffContextService {
  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

void main() {
  final texts = {
    'en': (
      'Customers',
      'New customer',
      'Person',
      'Organization',
      'Organization name *',
      'Phone',
      'Complete the required fields'
    ),
    'tr': (
      'Müşteriler',
      'Yeni müşteri',
      'Kişi',
      'Kuruluş',
      'Kuruluş adı *',
      'Telefon',
      'Zorunlu alanları doldurun'
    ),
    'es': (
      'Clientes',
      'Nuevo cliente',
      'Persona',
      'Organización',
      'Nombre de la organización *',
      'Teléfono',
      'Complete los campos obligatorios'
    ),
  };
  for (final entry in texts.entries) {
    testWidgets('${entry.key} customer form at narrow width', (tester) async {
      await tester.binding.setSurfaceSize(const Size(320, 568));
      addTearDown(() => tester.binding.setSurfaceSize(null));
      final context = StaffContextController(ContextFixture());
      context.selection = const ContextSelection(
          ContextOption('1', 'Tenant'), ContextOption('2', 'Location'));
      final controller = CustomerController(CustomerFixture(), context);
      final t = entry.value;
      await tester.pumpWidget(MaterialApp(
        locale: Locale(entry.key),
        supportedLocales: const [Locale('en'), Locale('tr'), Locale('es')],
        localizationsDelegates: GlobalMaterialLocalizations.delegates,
        home: CustomerScreen(controller: controller),
      ));
      await tester.pumpAndSettle();
      expect(find.text(t.$1), findsOneWidget);
      expect(find.text('İpek García'), findsOneWidget);
      await tester.tap(find.text(t.$2));
      await tester.pumpAndSettle();
      await tester.tap(find.text(t.$3));
      await tester.pumpAndSettle();
      await tester.tap(find.text(t.$4).last);
      await tester.pumpAndSettle();
      expect(find.widgetWithText(TextField, t.$5), findsOneWidget);
      expect(find.widgetWithText(TextField, t.$6), findsOneWidget);
      final save = entry.key == 'tr'
          ? 'Kaydet'
          : entry.key == 'es'
              ? 'Guardar'
              : 'Save';
      await tester.scrollUntilVisible(find.text(save), 300,
          scrollable: find
              .descendant(
                of: find.byKey(const ValueKey('customer-list-scroll')),
                matching: find.byType(Scrollable),
              )
              .first);
      await tester.tap(find.text(save));
      await tester.pump();
      expect(find.text(t.$7), findsOneWidget);
      expect(tester.takeException(), isNull);
      await tester.pumpWidget(const SizedBox());
      controller.dispose();
      context.dispose();
    });
  }
  testWidgets('existing error changes language and is a live region',
      (tester) async {
    final context = StaffContextController(ContextFixture());
    final controller = CustomerController(CustomerFixture(), context);
    Widget screen(String language) => MaterialApp(
          locale: Locale(language),
          supportedLocales: const [Locale('en'), Locale('tr'), Locale('es')],
          localizationsDelegates: GlobalMaterialLocalizations.delegates,
          home: CustomerScreen(controller: controller),
        );
    await tester.pumpWidget(screen('en'));
    await tester.pumpAndSettle();
    expect(find.text('Select a tenant and location'), findsOneWidget);
    await tester.pumpWidget(screen('es'));
    await tester.pumpAndSettle();
    final error = find.text('Seleccione una empresa y una sede');
    expect(error, findsOneWidget);
    expect(
      find.ancestor(
          of: error,
          matching: find.byWidgetPredicate((widget) =>
              widget is Semantics && widget.properties.liveRegion == true)),
      findsWidgets,
    );
    await tester.pumpWidget(const SizedBox());
    controller.dispose();
    context.dispose();
  });
}

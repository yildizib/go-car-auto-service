import 'dart:async';

import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:go_electric_client/service/customer_service.dart';
import 'package:go_electric_client/service/staff_context_service.dart';
import 'package:go_electric_client/ui/customer_screen.dart';
import 'package:go_electric_client/ui_service/customer_controller.dart';
import 'package:go_electric_client/ui_service/staff_context_controller.dart';

class FakeCustomerService implements CustomerService {
  @override
  Future<List<Customer>> search(String tenant, String location, String query,
          {bool suggestions = false, int offset = 0}) async =>
      [];
  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

class FakeContextService implements StaffContextService {
  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

class PagingCustomerService implements CustomerService {
  final offsets = <int>[];
  @override
  Future<List<Customer>> search(String tenant, String location, String query,
      {bool suggestions = false, int offset = 0}) async {
    offsets.add(offset);
    return List.generate(
        offset == 0 ? 25 : 1,
        (index) => Customer.fromJson({
              'id': '${offset + index + 1}',
              'version': '1',
              'kind': 'person',
              'firstName': 'Person',
              'lastName': '${offset + index}',
              'phone': '123',
              'email': null,
              'organizationName': null,
              'status': 'active',
            }));
  }

  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

class ContactCustomerService implements CustomerService {
  Map<String, Object?>? written;
  Customer get customer => Customer.fromJson({
        'id': '1',
        'version': '1',
        'kind': 'organization',
        'firstName': null,
        'lastName': null,
        'organizationName': 'Company',
        'phone': null,
        'email': null,
        'status': 'active',
        'contacts': [
          {
            'id': '2',
            'version': '3',
            'fullName': 'Contact',
            'phone': '123',
            'email': null,
            'isPrimary': false
          },
        ],
      });
  @override
  Future<List<Customer>> search(String tenant, String location, String query,
          {bool suggestions = false, int offset = 0}) async =>
      [customer];
  @override
  Future<Customer> detail(String tenant, String location, String id) async =>
      customer;
  @override
  Future<Map<String, Object?>> write(String method, String path, String tenant,
      String location, Map<String, Object?> body) async {
    written = body;
    return {};
  }

  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

class DelayedCustomerService extends ContactCustomerService {
  final pending = Completer<Customer>();
  @override
  Future<Customer> detail(String tenant, String location, String id) =>
      pending.future;
}

void main() {
  testWidgets('header stays visible and context reset clears form data',
      (tester) async {
    final context = StaffContextController(FakeContextService());
    context.selection = const ContextSelection(
        ContextOption('1', 'Tenant A'), ContextOption('2', 'Location A'));
    final controller = CustomerController(ContactCustomerService(), context);
    await tester
        .pumpWidget(MaterialApp(home: CustomerScreen(controller: controller)));
    await tester.pumpAndSettle();
    expect(find.text('Tenant: Tenant A'), findsOneWidget);
    expect(find.text('Location: Location A'), findsOneWidget);
    await tester.tap(find.text('Company'));
    await tester.pumpAndSettle();
    expect(find.text('Tenant: Tenant A'), findsOneWidget);
    await tester.tap(find.text('Edit customer'));
    await tester.pumpAndSettle();
    expect(find.text('Location: Location A'), findsOneWidget);
    await tester.enterText(
        find.widgetWithText(TextField, 'National ID (optional)'), 'secret-id');
    context.reset();
    await tester.pumpAndSettle();
    expect(controller.selected, isNull);
    expect(find.text('secret-id'), findsNothing);
    expect(find.text('Company'), findsNothing);
    expect(find.text('Tenant: —'), findsOneWidget);
    await tester.tap(find.text('New customer'));
    await tester.pumpAndSettle();
    expect(find.text('secret-id'), findsNothing);
    await tester.pumpWidget(const SizedBox());
    controller.dispose();
    context.dispose();
  });

  testWidgets('late detail cannot restore a previous context', (tester) async {
    final context = StaffContextController(FakeContextService());
    context.selection = const ContextSelection(
        ContextOption('1', 'Tenant A'), ContextOption('2', 'Location A'));
    final service = DelayedCustomerService();
    final controller = CustomerController(service, context);
    await tester
        .pumpWidget(MaterialApp(home: CustomerScreen(controller: controller)));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Company'));
    await tester.pump();
    context.reset();
    service.pending.complete(service.customer);
    await tester.pumpAndSettle();
    expect(controller.selected, isNull);
    expect(find.text('Company'), findsNothing);
    expect(find.text('New customer'), findsOneWidget);
    await tester.pumpWidget(const SizedBox());
    controller.dispose();
    context.dispose();
  });
  testWidgets('person form validates required fields before sending',
      (tester) async {
    final context = StaffContextController(FakeContextService());
    context.selection = const ContextSelection(
        ContextOption('1', 'Tenant'), ContextOption('2', 'Location'));
    final controller = CustomerController(FakeCustomerService(), context);
    await tester
        .pumpWidget(MaterialApp(home: CustomerScreen(controller: controller)));
    await tester.pumpAndSettle();
    await tester.tap(find.text('New customer'));
    await tester.pumpAndSettle();
    await tester.scrollUntilVisible(find.text('Save'), 300,
        scrollable: find
            .descendant(
                of: find.byKey(const ValueKey('customer-list-scroll')),
                matching: find.byType(Scrollable))
            .first);
    await tester.ensureVisible(find.text('Save'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Save'));
    await tester.pumpAndSettle();
    expect(find.text('Complete the required fields'), findsOneWidget);
    await tester.pumpWidget(const SizedBox());
    controller.dispose();
    context.dispose();
  });
  testWidgets('customer list navigates pages', (tester) async {
    final context = StaffContextController(FakeContextService());
    context.selection = const ContextSelection(
        ContextOption('1', 'Tenant'), ContextOption('2', 'Location'));
    final service = PagingCustomerService();
    final controller = CustomerController(service, context);
    await tester
        .pumpWidget(MaterialApp(home: CustomerScreen(controller: controller)));
    await tester.pumpAndSettle();
    await tester.scrollUntilVisible(find.text('Next'), 500,
        scrollable: find
            .descendant(
                of: find.byKey(const ValueKey('customer-list-scroll')),
                matching: find.byType(Scrollable))
            .first);
    await tester.ensureVisible(find.text('Next'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Next'));
    await tester.pumpAndSettle();
    expect(service.offsets, [0, 25]);
    expect(find.text('Page 2'), findsOneWidget);
    await tester.ensureVisible(find.text('Previous'));
    await tester.tap(find.text('Previous'));
    await tester.pumpAndSettle();
    expect(service.offsets, [0, 25, 0]);
    await tester.pumpWidget(const SizedBox());
    controller.dispose();
    context.dispose();
  });
  testWidgets('existing contact can be selected as primary', (tester) async {
    final context = StaffContextController(FakeContextService());
    context.selection = const ContextSelection(
        ContextOption('1', 'Tenant'), ContextOption('2', 'Location'));
    final service = ContactCustomerService();
    final controller = CustomerController(service, context);
    await tester
        .pumpWidget(MaterialApp(home: CustomerScreen(controller: controller)));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Company'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Contact'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Primary contact'));
    await tester.tap(find.text('Save'));
    await tester.pumpAndSettle();
    expect(service.written?['version'], '3');
    expect((service.written?['contact'] as Map)['isPrimary'], isTrue);
    await tester.pumpWidget(const SizedBox());
    controller.dispose();
    context.dispose();
  });
}

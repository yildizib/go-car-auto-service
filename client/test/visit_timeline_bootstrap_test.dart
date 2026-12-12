import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:go_electric_client/bootstrap.dart';
import 'package:go_electric_client/ui/app.dart';

void main() {
  testWidgets('configured staff bootstrap wires the timeline controller',
      (tester) async {
    const apiBase = String.fromEnvironment('GO_ELECTRIC_API_BASE_URL');
    if (apiBase.isEmpty) return;
    const storage =
        MethodChannel('plugins.it_nomads.com/flutter_secure_storage');
    tester.binding.defaultBinaryMessenger
        .setMockMethodCallHandler(storage, (call) async => null);
    startApp(platform: false);
    await tester.pumpAndSettle();
    final app = tester.widget<FoundationApp>(find.byType(FoundationApp));
    expect(app.visits, isNotNull);
    expect(app.visits!.timeline, isNotNull);
    await tester.pumpWidget(const SizedBox());
    tester.binding.defaultBinaryMessenger
        .setMockMethodCallHandler(storage, null);
  });
}

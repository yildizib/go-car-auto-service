import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:go_electric_client/ui/business_copy.dart';

void main() {
  testWidgets('status copy follows locale and does not alter unknown values',
      (tester) async {
    for (final entry in {
      'en': 'Scheduled',
      'tr': 'Planlandı',
      'es': 'Programada',
    }.entries) {
      await tester.pumpWidget(MaterialApp(
        locale: Locale(entry.key),
        localizationsDelegates: GlobalMaterialLocalizations.delegates,
        supportedLocales: const [Locale('en'), Locale('tr'), Locale('es')],
        home: Builder(builder: (context) {
          return Column(children: [
            Text(businessStatus(context, 'scheduled')),
            Text(businessStatus(context, 'unrecognized')),
          ]);
        }),
      ));
      expect(find.text(entry.value), findsOneWidget);
      expect(find.text('unrecognized'), findsOneWidget);
    }
  });
}

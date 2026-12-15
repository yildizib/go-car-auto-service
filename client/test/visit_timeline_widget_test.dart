import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:go_electric_client/ui/visit_timeline_widget.dart';
import 'package:go_electric_client/ui/visit_screen.dart';
import 'package:go_electric_client/service/visit_timeline_service.dart';
import 'package:go_electric_client/ui_service/visit_controller.dart';
import 'package:go_electric_client/ui_service/visit_timeline_controller.dart';
import 'visit_test.dart' as visits;

const id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
const instant = '2026-01-02T00:00:00.123456Z';

class FakeTimeline extends ChangeNotifier implements VisitTimelineController {
  FakeTimeline({this.beforeStatus = 'open', this.afterStatus = 'closed'});

  final String beforeStatus, afterStatus;
  String? lastFrom, lastTo;
  @override
  bool loading = false;
  @override
  TimelineError? error;
  @override
  int pageIndex = 0;
  @override
  bool get canPrevious => false;
  @override
  bool get canNext => false;
  @override
  TimelineDetail? detail;
  @override
  List<TimelineSummary> items = [
    TimelineSummary.fromJson({
      'requestId': id,
      'createdAt': instant,
      'actorName': 'Historical name',
      'eventCount': 1,
      'eventTypes': [
        {'action': 'visit.update_open', 'subjectType': 'service_visit'}
      ],
    })
  ];
  @override
  Future<void> list(String visit, {String? start, String? end}) async {
    lastFrom = start;
    lastTo = end;
    detail = null;
  }

  @override
  Future<void> show(String request) async {
    detail = TimelineDetail.fromJson({
      'requestId': id,
      'createdAt': instant,
      'actorName': 'Historical name',
      'events': [
        {
          'id': '1',
          'action': 'visit.update_open',
          'subjectType': 'service_visit',
          'createdAt': instant,
          'actorName': 'Historical name',
          'before': {'status': beforeStatus},
          'after': {'status': afterStatus}
        }
      ]
    });
    notifyListeners();
  }

  @override
  void clear({bool notify = true}) {}
  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

class TimelineService implements VisitTimelineService {
  @override
  Future<TimelinePage> list(String tenant, String location, String visit,
          {String? from, String? to, String? cursor}) async =>
      TimelinePage.fromJson({
        'items': [
          {
            'requestId': id,
            'createdAt': instant,
            'actorName': 'Historical name',
            'eventCount': 1,
            'eventTypes': [
              {'action': 'visit.update_open', 'subjectType': 'service_visit'}
            ],
          }
        ],
        'nextCursor': null,
      });
  @override
  Future<TimelineDetail> detail(
          String tenant, String location, String visit, String request) =>
      Future.error(const TimelineException(403));
}

void main() {
  for (final (language, title, back, before) in [
    ('en', 'Timeline', 'Back to timeline', 'Before — Status: Open'),
    ('tr', 'Zaman çizelgesi', 'Zaman çizelgesine dön', 'Önce — Durum: Açık'),
    ('es', 'Historial', 'Volver al historial', 'Antes — Estado: Abierta'),
  ]) {
    testWidgets('localized grouped timeline in $language', (tester) async {
      final controller = FakeTimeline();
      await tester.pumpWidget(MaterialApp(
        locale: Locale(language),
        supportedLocales: const [Locale('en'), Locale('tr'), Locale('es')],
        localizationsDelegates: GlobalMaterialLocalizations.delegates,
        home: Scaffold(
            body: SingleChildScrollView(
                child: VisitTimeline(controller: controller, visitId: '9'))),
      ));
      await tester.pumpAndSettle();
      expect(find.text(title), findsOneWidget);
      expect(find.textContaining('Historical name'), findsOneWidget);
      expect(find.textContaining(DateTime.parse(instant).toLocal().toString()),
          findsOneWidget);
      await tester.tap(find.byType(ListTile));
      await tester.pumpAndSettle();
      expect(find.text(back), findsOneWidget);
      expect(find.text(before), findsOneWidget);
    });
  }
  testWidgets('checklist statuses display as localized timeline values',
      (tester) async {
    final controller =
        FakeTimeline(beforeStatus: 'done', afterStatus: 'not_applicable');
    await tester.pumpWidget(MaterialApp(
      locale: const Locale('tr'),
      supportedLocales: const [Locale('tr')],
      localizationsDelegates: GlobalMaterialLocalizations.delegates,
      home: Scaffold(body: VisitTimeline(controller: controller, visitId: '9')),
    ));
    await tester.tap(find.byType(ListTile));
    await tester.pumpAndSettle();
    expect(find.text('Önce — Durum: Tamamlandı'), findsOneWidget);
    expect(find.text('Sonra — Durum: Uygulanamaz'), findsOneWidget);
  });
  testWidgets('empty and forbidden states are distinct', (tester) async {
    final controller = FakeTimeline()..items = [];
    await tester.pumpWidget(MaterialApp(
        home: Scaffold(
            body: VisitTimeline(controller: controller, visitId: '9'))));
    await tester.pumpAndSettle();
    expect(find.text('No timeline actions.'), findsOneWidget);
    controller.error = TimelineError.forbidden;
    controller.notifyListeners();
    await tester.pump();
    expect(find.text('Timeline access forbidden.'), findsOneWidget);
    expect(find.text('No timeline actions.'), findsNothing);
  });

  testWidgets('visit detail loads timeline and clears it on permission loss',
      (tester) async {
    final context = visits.selection();
    final access = visits.FakeAccess()..permissions.add('history.read');
    final timeline = VisitTimelineController(TimelineService(), context);
    final controller =
        VisitController(visits.FakeVisits(), context, timeline: timeline);
    await tester.pumpWidget(MaterialApp(
        home: VisitScreen(
            controller: controller, administration: access, initialId: '8')));
    await tester.pumpAndSettle();
    expect(timeline.items, hasLength(1));
    expect(find.text('Timeline'), findsOneWidget);
    access.revoke('visit.read');
    await tester.pumpAndSettle();
    expect(timeline.items, isEmpty);
    expect(find.text('Access denied.'), findsOneWidget);
    await tester.pumpWidget(const SizedBox());
    controller.dispose();
    access.dispose();
    context.dispose();
  });

  testWidgets('revoking history hides timeline without hiding visit',
      (tester) async {
    final context = visits.selection();
    final access = visits.FakeAccess()..permissions.add('history.read');
    final timeline = VisitTimelineController(TimelineService(), context);
    final controller =
        VisitController(visits.FakeVisits(), context, timeline: timeline);
    await tester.pumpWidget(MaterialApp(
        home: VisitScreen(
            controller: controller, administration: access, initialId: '8')));
    await tester.pumpAndSettle();
    expect(timeline.items, hasLength(1));
    access.revoke('history.read');
    await tester.pumpAndSettle();
    expect(timeline.items, isEmpty);
    expect(controller.selected, isNotNull);
    expect(find.text('Access forbidden.'), findsOneWidget);
    expect(find.text('Timeline'), findsNothing);
    await tester.pumpWidget(const SizedBox());
    controller.dispose();
    access.dispose();
    context.dispose();
  });

  testWidgets('timeline filter values are forwarded with a fresh page',
      (tester) async {
    final controller = FakeTimeline();
    await tester.pumpWidget(MaterialApp(
        home: Scaffold(
            body: SingleChildScrollView(
                child: VisitTimeline(controller: controller, visitId: '9')))));
    await tester.pumpAndSettle();
    await tester.enterText(find.widgetWithText(TextField, 'From (ISO offset)'),
        '2026-01-01T00:00:00Z');
    await tester.enterText(find.widgetWithText(TextField, 'To (ISO offset)'),
        '2026-02-01T00:00:00Z');
    await tester.ensureVisible(find.text('Apply filters'));
    await tester.tap(find.text('Apply filters'));
    await tester.pump();
    expect(controller.lastFrom, '2026-01-01T00:00:00Z');
    expect(controller.lastTo, '2026-02-01T00:00:00Z');
  });
}

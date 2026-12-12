import 'dart:async';
import 'package:flutter/foundation.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_electric_client/service/staff_context_service.dart';
import 'package:go_electric_client/service/visit_timeline_service.dart';
import 'package:go_electric_client/ui_service/staff_context_controller.dart';
import 'package:go_electric_client/ui_service/visit_timeline_controller.dart';

const requestId = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
const timestamp = '2026-01-02T00:00:00.123456Z';
Map<String, Object?> summary() => {
      'requestId': requestId,
      'createdAt': timestamp,
      'actorName': 'Historical name',
      'eventCount': 1,
      'eventTypes': [
        {'action': 'visit.update_open', 'subjectType': 'service_visit'}
      ],
    };

class TestContext extends ChangeNotifier implements StaffContextController {
  @override
  ContextSelection? selection;
  void select(ContextSelection? next) {
    selection = next;
    notifyListeners();
  }

  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

class TestService implements VisitTimelineService {
  final pending = <Completer<TimelinePage>>[];
  final cursors = <String?>[];
  TimelineDetail? detailResponse;
  @override
  Future<TimelinePage> list(String tenant, String location, String visit,
      {String? from, String? to, String? cursor}) {
    cursors.add(cursor);
    final result = Completer<TimelinePage>();
    pending.add(result);
    return result.future;
  }

  @override
  Future<TimelineDetail> detail(
          String tenant, String location, String visit, String request) =>
      detailResponse == null
          ? Future.error(const TimelineException(403))
          : Future.value(detailResponse);
}

void main() {
  test('parses UTC groups and retains only permitted event fields', () {
    final action = TimelineSummary.fromJson(summary());
    expect(action.createdAt, timestamp);
    expect(action.actorName, 'Historical name');
    expect(action.eventTypes.single.action, 'visit.update_open');
    final detail = TimelineDetail.fromJson({
      'requestId': requestId,
      'createdAt': timestamp,
      'actorName': 'Historical name',
      'events': [
        {
          'id': '3',
          'action': 'visit.update_open',
          'subjectType': 'service_visit',
          'createdAt': timestamp,
          'actorName': 'Historical name',
          'before': {'status': 'open', 'phone': 'private'},
          'after': {'odometerKm': 12, 'complaint': 'private'},
        }
      ]
    });
    expect(detail.events.single.before, {'status': 'open'});
    expect(detail.events.single.after, {'odometerKm': 12});
    expect(
        () => TimelineSummary.fromJson(
            {...summary(), 'createdAt': '2026-01-02T00:00:00'}),
        throwsFormatException);
    expect(() => TimelineSummary.fromJson({...summary(), 'eventCount': 2}),
        throwsFormatException);
  });

  test('context changes fence stale data and 403 clears visible actions',
      () async {
    final context = TestContext()
      ..select(const ContextSelection(
          ContextOption('1', 'One'), ContextOption('2', 'North')));
    final service = TestService();
    final controller = VisitTimelineController(service, context);
    final old = controller.list('9');
    context.select(const ContextSelection(
        ContextOption('1', 'One'), ContextOption('3', 'South')));
    final current = controller.list('9');
    service.pending[1].complete(TimelinePage.fromJson({
      'items': [summary()],
      'nextCursor': null
    }));
    await current;
    service.pending[0].completeError(const TimelineException(403));
    await old;
    expect(controller.items, hasLength(1));
    expect(controller.error, isNull);
    await controller.show(requestId);
    expect(controller.error, TimelineError.forbidden);
    expect(controller.items, isEmpty);
    controller.dispose();
    context.dispose();
  });

  test('pagination forwards filters and errors clear protected state',
      () async {
    final context = TestContext()
      ..select(const ContextSelection(
          ContextOption('1', 'One'), ContextOption('2', 'North')));
    final service = TestService();
    final controller = VisitTimelineController(service, context);
    final first = controller.list('9',
        start: '2026-01-01T00:00:00Z', end: '2026-02-01T00:00:00Z');
    service.pending.single.complete(TimelinePage.fromJson({
      'items': [summary()],
      'nextCursor': 'YWJj'
    }));
    await first;
    expect(controller.pageIndex, 0);
    final next = controller.nextPage();
    expect(service.cursors.last, 'YWJj');
    service.pending.last.complete(TimelinePage.fromJson({
      'items': [summary()],
      'nextCursor': null
    }));
    await next;
    expect(controller.pageIndex, 1);
    service.detailResponse = TimelineDetail.fromJson({
      'requestId': requestId,
      'createdAt': timestamp,
      'actorName': 'Historical name',
      'events': [
        {
          'id': '4',
          'action': 'visit.update_open',
          'subjectType': 'service_visit',
          'createdAt': timestamp,
          'actorName': 'Historical name',
          'before': <String, Object?>{},
          'after': <String, Object?>{},
        }
      ],
    });
    await controller.show(requestId);
    expect(controller.detail, isNotNull);
    final callsBeforeBack = service.pending.length;
    controller.backToList();
    expect(controller.pageIndex, 1);
    expect(service.pending.length, callsBeforeBack);
    final previous = controller.previousPage();
    expect(service.cursors.last, isNull);
    service.pending.last
        .complete(TimelinePage.fromJson({'items': [], 'nextCursor': null}));
    await previous;
    expect(controller.items, hasLength(1));
    expect(controller.from, '2026-01-01T00:00:00Z');
    expect(controller.to, '2026-02-01T00:00:00Z');
    final expired = controller.list('9');
    expect(service.cursors.last, isNull);
    service.pending.last.completeError(const TimelineException(401));
    await expired;
    expect(controller.error, TimelineError.expired);
    expect(controller.items, isEmpty);
    final invalid = controller.list('9');
    service.pending.last.completeError(const TimelineException(400));
    await invalid;
    expect(controller.error, TimelineError.invalid);
    final failure = controller.list('9');
    service.pending.last.completeError(StateError('network'));
    await failure;
    expect(controller.error, TimelineError.unavailable);
    controller.dispose();
    context.dispose();
  });

  test('selection is required before making a request', () async {
    final context = TestContext();
    final service = TestService();
    final controller = VisitTimelineController(service, context);
    await controller.list('9');
    expect(controller.error, TimelineError.forbidden);
    expect(service.pending, isEmpty);
    controller.dispose();
    context.dispose();
  });
}

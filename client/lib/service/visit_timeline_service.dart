import '../core/api_contract.dart';
import '../core/visit_timeline.dart';
import '../facade/visit_timeline_facade.dart';
export '../core/visit_timeline.dart';

class TimelineException implements Exception {
  const TimelineException(this.statusCode);
  final int statusCode;
}

class VisitTimelineService {
  VisitTimelineService(this._facade);
  final VisitTimelineFacade _facade;
  Future<T> _run<T>(Future<T> Function() work) async {
    try {
      return await work();
    } on ApiFailure catch (error) {
      throw TimelineException(error.statusCode);
    }
  }

  Future<TimelinePage> list(
    String tenant,
    String location,
    String visit, {
    String? from,
    String? to,
    String? cursor,
  }) =>
      _run(
        () => _facade.list(
          tenant,
          location,
          visit,
          from: from,
          to: to,
          cursor: cursor,
        ),
      );
  Future<TimelineDetail> detail(
    String tenant,
    String location,
    String visit,
    String request,
  ) =>
      _run(() => _facade.detail(tenant, location, visit, request));
}

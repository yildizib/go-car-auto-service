import 'api_contract.dart';

String _uuid(Object? value) {
  if (value is! String ||
      !RegExp(
        r'^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$',
      ).hasMatch(value)) {
    throw const FormatException('Invalid request ID');
  }
  return value;
}

String _utc(Object? value) {
  final text = value as String;
  parseUtcInstant(text);
  return text;
}

class TimelineEventType {
  TimelineEventType.fromJson(Map<String, Object?> json)
      : action = json['action'] as String,
        subjectType = json['subjectType'] as String;
  final String action, subjectType;
}

class TimelineSummary {
  TimelineSummary.fromJson(Map<String, Object?> json)
      : requestId = _uuid(json['requestId']),
        createdAt = _utc(json['createdAt']),
        actorName = json['actorName'] as String,
        eventCount = json['eventCount'] as int,
        eventTypes = (json['eventTypes'] as List)
            .map(
              (value) => TimelineEventType.fromJson(
                Map<String, Object?>.from(value as Map),
              ),
            )
            .toList(growable: false) {
    if (eventCount < 1 || eventCount != eventTypes.length) {
      throw const FormatException('Invalid event count');
    }
  }
  final String requestId, createdAt, actorName;
  final int eventCount;
  final List<TimelineEventType> eventTypes;
}

class TimelinePage {
  TimelinePage.fromJson(Map<String, Object?> json)
      : items = (json['items'] as List)
            .map((value) => TimelineSummary.fromJson(
                Map<String, Object?>.from(value as Map)))
            .toList(growable: false),
        nextCursor = json['nextCursor'] as String? {
    if (nextCursor != null &&
        (nextCursor!.isEmpty ||
            nextCursor!.length > 1024 ||
            !RegExp(r'^[A-Za-z0-9_-]+$').hasMatch(nextCursor!))) {
      throw const FormatException('Invalid cursor');
    }
  }
  final List<TimelineSummary> items;
  final String? nextCursor;
}

class TimelineEvent extends TimelineEventType {
  TimelineEvent.fromJson(super.json)
      : id = DecimalId(json['id'] as String).value,
        createdAt = _utc(json['createdAt']),
        actorName = json['actorName'] as String,
        before = _fields(json['before']),
        after = _fields(json['after']),
        super.fromJson();
  final String id, createdAt, actorName;
  final Map<String, Object?> before, after;
}

Map<String, Object?> _fields(Object? value) {
  final data = Map<String, Object?>.from(value as Map);
  return {
    if (data['status'] is String) 'status': data['status'],
    if (data['odometerKm'] is int) 'odometerKm': data['odometerKm'],
  };
}

class TimelineDetail {
  TimelineDetail.fromJson(Map<String, Object?> json)
      : requestId = _uuid(json['requestId']),
        createdAt = _utc(json['createdAt']),
        actorName = json['actorName'] as String,
        events = (json['events'] as List)
            .map(
              (value) => TimelineEvent.fromJson(
                  Map<String, Object?>.from(value as Map)),
            )
            .toList(growable: false) {
    if (events.isEmpty) throw const FormatException('Empty action');
  }
  final String requestId, createdAt, actorName;
  final List<TimelineEvent> events;
}

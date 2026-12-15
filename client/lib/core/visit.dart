import 'api_contract.dart';

String? _id(Object? value) =>
    value == null ? null : DecimalId(value as String).value;
String? _instant(Object? value) {
  if (value == null) return null;
  final result = value as String;
  parseUtcInstant(result);
  return result;
}

class Visit {
  factory Visit.detailFromJson(Map<String, Object?> json) {
    const requiredKeys = [
      'id',
      'version',
      'locationId',
      'customerId',
      'vehicleId',
      'customerName',
      'plate',
      'status',
      'createdAt',
      'closedAt',
      'appointmentId',
      'previousVisitId',
      'odometerKm',
      'odometerUnavailableReason',
      'complaint',
      'resultSummary',
      'pendingItemsReason',
      'cancellationReason',
      'transferReason',
      'updatedAt',
      'handovers',
    ];
    // Nullable properties must still be present in the detail contract.
    for (final key in requiredKeys) {
      if (!json.containsKey(key)) {
        throw const FormatException('Incomplete visit detail');
      }
    }
    if (!json.containsKey('odometerKm') ||
        json['complaint'] is! String ||
        json['handovers'] is! List) {
      throw const FormatException('Incomplete visit detail');
    }
    return Visit.fromJson(json);
  }
  Visit.fromJson(Map<String, Object?> json)
      : id = DecimalId(json['id'] as String).value,
        version = DecimalId(json['version'] as String).value,
        locationId = DecimalId(json['locationId'] as String).value,
        customerId = DecimalId(json['customerId'] as String).value,
        vehicleId = DecimalId(json['vehicleId'] as String).value,
        customerName = json['customerName'] as String,
        plate = json['plate'] as String,
        status = json['status'] as String,
        createdAt = _instant(json['createdAt'])!,
        closedAt = _instant(json['closedAt']),
        appointmentId = _id(json['appointmentId']),
        previousVisitId = _id(json['previousVisitId']),
        nextVisitIds = List.unmodifiable(
            (json['nextVisitIds'] as List? ?? const [])
                .map((id) => DecimalId(id as String).value)),
        locationName = json['locationName'] as String?,
        odometerKm = json['odometerKm'] as int?,
        odometerUnavailableReason =
            json['odometerUnavailableReason'] as String?,
        complaint = json['complaint'] as String?,
        resultSummary = json['resultSummary'] as String?,
        pendingItemsReason = json['pendingItemsReason'] as String?,
        cancellationReason = json['cancellationReason'] as String?,
        transferReason = json['transferReason'] as String?,
        updatedAt = _instant(json['updatedAt']),
        handovers = (json['handovers'] as List?)
            ?.map((value) =>
                VisitHandover.fromJson(Map<String, Object?>.from(value as Map)))
            .toList(growable: false) {
    if (!{'open', 'closed', 'canceled'}.contains(status)) {
      throw const FormatException('Invalid visit status');
    }
  }
  final String id, version, locationId, customerId, vehicleId;
  final String customerName, plate, status, createdAt;
  final String? closedAt, appointmentId, previousVisitId, complaint, updatedAt;
  final String? locationName;
  final List<String> nextVisitIds;
  final int? odometerKm;
  final String? odometerUnavailableReason, resultSummary, pendingItemsReason;
  final String? cancellationReason, transferReason;
  final List<VisitHandover>? handovers;
  DateTime get localCreatedAt => parseUtcInstant(createdAt).toLocal();
}

enum VisitLifecycle { close, cancel }

class VisitHandover {
  VisitHandover.fromJson(Map<String, Object?> json)
      : kind = json['kind'] as String,
        personName = json['personName'] as String,
        personPhone = json['personPhone'] as String?,
        createdAt = _instant(json['createdAt'])! {
    if (!{'dropoff', 'pickup'}.contains(kind) ||
        !json.containsKey('personPhone')) {
      throw const FormatException('Invalid handover');
    }
  }
  final String kind, personName, createdAt;
  final String? personPhone;
}

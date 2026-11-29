import 'api_contract.dart';

class Appointment {
  Appointment.fromJson(Map<String, Object?> json)
      : id = DecimalId(json['id'] as String).value,
        locationId = DecimalId(json['locationId'] as String).value,
        version = DecimalId(json['version'] as String).value,
        contactName = json['contactName'] as String,
        contactPhone = json['contactPhone'] as String,
        reason = json['reason'] as String,
        plateHint = json['plateHint'] as String?,
        customerId = json['customerId'] == null
            ? null
            : DecimalId(json['customerId'] as String).value,
        vehicleId = json['vehicleId'] == null
            ? null
            : DecimalId(json['vehicleId'] as String).value,
        status = json['status'] as String,
        scheduledAt = json['scheduledAt'] as String {
    parseUtcInstant(scheduledAt);
  }
  final String id, locationId, version, contactName, contactPhone, reason;
  final String? plateHint, customerId, vehicleId;
  final String status, scheduledAt;
  DateTime get localTime => parseUtcInstant(scheduledAt).toLocal();
}

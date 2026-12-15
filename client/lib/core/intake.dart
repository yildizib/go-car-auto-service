import 'api_contract.dart';

class IntakePreview {
  IntakePreview.fromJson(Map<String, Object?> json)
      : appointmentId = DecimalId(json['appointmentId'] as String).value,
        version = DecimalId(json['version'] as String).value,
        locationId = DecimalId(json['locationId'] as String).value,
        customerId = json['customerId'] == null
            ? null
            : DecimalId(json['customerId'] as String).value,
        vehicleId = json['vehicleId'] == null
            ? null
            : DecimalId(json['vehicleId'] as String).value,
        contactName = json['contactName'] as String,
        contactPhone = json['contactPhone'] as String,
        complaint = json['complaint'] as String,
        plateHint = json['plateHint'] as String?,
        canConvert = json['canConvert'] as bool;
  final String appointmentId,
      version,
      locationId,
      contactName,
      contactPhone,
      complaint;
  final String? customerId, vehicleId, plateHint;
  final bool canConvert;
}

class IntakeResolution {
  IntakeResolution.fromJson(Map<String, Object?> json)
      : customerId = DecimalId(json['customerId'] as String).value,
        vehicleId = DecimalId(json['vehicleId'] as String).value,
        locationId = DecimalId(json['locationId'] as String).value,
        customerName = json['customerName'] as String,
        plate = json['plate'] as String,
        vin = json['vin'] as String?;

  final String customerId, vehicleId, locationId, customerName, plate;
  final String? vin;
}

class IntakeCreated {
  IntakeCreated.fromJson(Map<String, Object?> json)
      : id = DecimalId(json['id'] as String).value,
        version = DecimalId(json['version'] as String).value,
        locationId = DecimalId(json['locationId'] as String).value,
        customerId = DecimalId(json['customerId'] as String).value,
        vehicleId = DecimalId(json['vehicleId'] as String).value,
        appointmentId = _appointmentId(json),
        status = _status(json['status']),
        createdAt = parseUtcInstant(json['createdAt'] as String);

  static String? _appointmentId(Map<String, Object?> json) {
    if (!json.containsKey('appointmentId')) {
      throw const FormatException('Missing appointment ID');
    }
    final value = json['appointmentId'];
    return value == null ? null : DecimalId(value as String).value;
  }

  static String _status(Object? value) {
    if (value != 'open') throw const FormatException('Invalid visit status');
    return 'open';
  }

  final String id, version, locationId, customerId, vehicleId, status;
  final String? appointmentId;
  final DateTime createdAt;
}

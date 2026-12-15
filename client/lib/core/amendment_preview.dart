import 'api_contract.dart';

class AmendmentPreview {
  AmendmentPreview.visit(Map<String, Object?> json)
      : id = DecimalId(json['id'] as String).value,
        version = DecimalId(json['version'] as String).value,
        current = Map.unmodifiable({
          'resultSummary': json['currentResultSummary'] as String?,
        }),
        proposed = Map.unmodifiable({
          'resultSummary': json['proposedResultSummary'] as String,
        });

  AmendmentPreview.vehicle(Map<String, Object?> json)
      : id = DecimalId(json['id'] as String).value,
        version = DecimalId(json['version'] as String).value,
        current = _vehicleFields(json['currentVehicle'] as Map),
        proposed = _vehicleFields(json['proposedVehicle'] as Map);

  final String id, version;
  final Map<String, String?> current, proposed;

  static Map<String, String?> _vehicleFields(Map json) {
    final status = json['status'];
    if (status != 'active' && status != 'inactive') {
      throw const FormatException('Invalid vehicle status');
    }
    return Map.unmodifiable({
      'plate': json['plate'] as String,
      'plateCountry': json['plateCountry'] as String?,
      'vin': json['vin'] as String?,
      'make': json['make'] as String?,
      'model': json['model'] as String?,
      'status': status as String,
    });
  }
}

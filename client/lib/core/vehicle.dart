import 'api_contract.dart';

class Vehicle {
  Vehicle.fromJson(Map<String, Object?> json)
      : id = DecimalId(json['id'] as String).value,
        version = DecimalId(json['version'] as String).value,
        plate = json['plate'] as String,
        plateCountry = json['plateCountry'] as String?,
        vin = json['vin'] as String?,
        make = json['make'] as String?,
        model = json['model'] as String?,
        status = json['status'] as String,
        delivered = json['delivered'] as bool?,
        associations = (json['associations'] as List? ?? [])
            .map(
              (item) => VehicleAssociation.fromJson(
                Map<String, Object?>.from(item as Map),
              ),
            )
            .toList(growable: false);

  final String id, version, plate, status;
  final String? plateCountry, vin, make, model;
  // List responses omit delivery state; a detail response must supply it.
  final bool? delivered;
  final List<VehicleAssociation> associations;
}

class VehicleAssociation {
  VehicleAssociation.fromJson(Map<String, Object?> json)
      : id = DecimalId(json['id'] as String).value,
        customerId = DecimalId(json['customerId'] as String).value,
        validFrom = DateTime.parse(json['validFrom'] as String),
        validTo = json['validTo'] == null
            ? null
            : DateTime.parse(json['validTo'] as String);
  final String id, customerId;
  final DateTime validFrom;
  final DateTime? validTo;
}

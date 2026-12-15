import 'api_contract.dart';
import 'visit.dart';

enum HistorySubjectKind { customer, vehicle }

typedef HistorySubject = ({HistorySubjectKind kind, String id});

class HistoryReference {
  HistoryReference.fromJson(Map<String, Object?> json, {required bool visit})
      : customerId = DecimalId(json['customerId'] as String).value,
        customerName = json['customerName'] as String,
        customerDeleted = json['customerDeleted'] as bool,
        vehicleId = DecimalId(json['vehicleId'] as String).value,
        plate = json['plate'] as String,
        vehicleDeleted = json['vehicleDeleted'] as bool,
        customerKind = visit ? null : json['customerKind'] as String {
    if (!visit && customerKind != 'person' && customerKind != 'organization') {
      throw const FormatException('Invalid history customer kind');
    }
  }

  final String customerId, customerName, vehicleId, plate;
  final bool customerDeleted, vehicleDeleted;
  final String? customerKind;
}

class HistoryVisit {
  HistoryVisit.fromJson(Map<String, Object?> json)
      : visit = Visit.fromJson(json),
        locationName = json['locationName'] as String,
        reference = HistoryReference.fromJson(json, visit: true);

  final Visit visit;
  final String locationName;
  final HistoryReference reference;
}

class HistoryAssociation {
  HistoryAssociation.fromJson(Map<String, Object?> json)
      : id = DecimalId(json['id'] as String).value,
        reference = HistoryReference.fromJson(json, visit: false),
        validFrom = parseUtcInstant(json['validFrom'] as String),
        validTo = json['validTo'] == null
            ? null
            : parseUtcInstant(json['validTo'] as String);

  final String id;
  final HistoryReference reference;
  final DateTime validFrom;
  final DateTime? validTo;
}

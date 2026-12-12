import 'api_contract.dart';

String _requiredString(Map<String, Object?> json, String key) {
  final value = json[key];
  if (value is! String) throw const FormatException('Invalid operation');
  return value;
}

String? _nullableString(Map<String, Object?> json, String key) {
  final value = json[key];
  if (value != null && value is! String) {
    throw const FormatException('Invalid operation');
  }
  return value as String?;
}

class MaintenanceOperation {
  MaintenanceOperation.fromJson(Map<String, Object?> json)
      : id = DecimalId(_requiredString(json, 'id')).value,
        version = DecimalId(_requiredString(json, 'version')).value,
        visitId = DecimalId(_requiredString(json, 'visitId')).value,
        kind = _requiredString(json, 'kind'),
        revisionId = _nullableString(json, 'templateRevisionId'),
        note = _nullableString(json, 'note'),
        createdBy = DecimalId(_requiredString(json, 'createdBy')).value,
        createdAt = parseUtcInstant(_requiredString(json, 'createdAt')),
        updatedBy = _nullableString(json, 'updatedBy'),
        updatedAt = _nullableString(json, 'updatedAt') == null
            ? null
            : parseUtcInstant(_requiredString(json, 'updatedAt'));
  final String id, version, visitId, kind, createdBy;
  final String? revisionId, note, updatedBy;
  final DateTime createdAt;
  final DateTime? updatedAt;
}

class MaintenanceItem {
  MaintenanceItem.fromJson(Map<String, Object?> json)
      : id = DecimalId(_requiredString(json, 'id')).value,
        version = DecimalId(_requiredString(json, 'version')).value,
        status = _requiredString(json, 'status'),
        labelTr = _requiredString(json, 'labelTrSnapshot'),
        labelEn = _requiredString(json, 'labelEnSnapshot'),
        labelEs = _requiredString(json, 'labelEsSnapshot'),
        reason = _nullableString(json, 'notApplicableReason'),
        createdBy = DecimalId(_requiredString(json, 'createdBy')).value,
        createdAt = parseUtcInstant(_requiredString(json, 'createdAt')),
        updatedBy = _nullableString(json, 'updatedBy'),
        updatedAt = _nullableString(json, 'updatedAt') == null
            ? null
            : parseUtcInstant(_requiredString(json, 'updatedAt')) {
    if (!{'pending', 'done', 'not_applicable'}.contains(status)) {
      throw const FormatException('Invalid checklist state');
    }
  }
  final String id, version, status, labelTr, labelEn, labelEs, createdBy;
  final String? reason, updatedBy;
  final DateTime createdAt;
  final DateTime? updatedAt;
  String label(String language) => switch (language) {
        'tr' => labelTr,
        'es' => labelEs,
        _ => labelEn,
      };
}

class MaintenanceDetail {
  MaintenanceDetail.fromJson(Map<String, Object?> json)
      : operation = MaintenanceOperation.fromJson(
            Map<String, Object?>.from(json['operation'] as Map)),
        items = (json['items'] as List)
            .map((item) => MaintenanceItem.fromJson(
                Map<String, Object?>.from(item as Map)))
            .toList(growable: false);
  final MaintenanceOperation operation;
  final List<MaintenanceItem> items;
}

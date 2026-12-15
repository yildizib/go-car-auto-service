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
        title = _nullableString(json, 'title'),
        note = _nullableString(json, 'note'),
        createdBy = DecimalId(_requiredString(json, 'createdBy')).value,
        createdAt = parseUtcInstant(_requiredString(json, 'createdAt')),
        updatedBy = _nullableString(json, 'updatedBy'),
        updatedAt = _nullableString(json, 'updatedAt') == null
            ? null
            : parseUtcInstant(_requiredString(json, 'updatedAt')) {
    if (kind == 'free' && (revisionId != null || title == null)) {
      throw const FormatException('Invalid free operation');
    }
  }
  final String id, version, visitId, kind, createdBy;
  final String? revisionId, title, note, updatedBy;
  bool get isFree => kind == 'free';
  final DateTime createdAt;
  final DateTime? updatedAt;
}

class FreeOperationContent {
  const FreeOperationContent._(this.title, this.note);

  static const titleLimit = 120;
  static const noteLimit = 5000;
  final String title, note;

  static bool isValid(String value, int limit) {
    final trimmed = value.trim();
    return trimmed.isNotEmpty &&
        !trimmed.contains('\u0000') &&
        trimmed.runes.length <= limit;
  }

  static FreeOperationContent? validate(String title, String note,
      {bool allowEmptyNote = false}) {
    if (!isValid(title, titleLimit) ||
        !(isValid(note, noteLimit) ||
            (allowEmptyNote && note.trim().isEmpty))) {
      return null;
    }
    return FreeOperationContent._(title.trim(), note.trim());
  }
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
            .toList(growable: false) {
    if (operation.isFree && items.isNotEmpty) {
      throw const FormatException('Invalid free operation items');
    }
  }
  final MaintenanceOperation operation;
  final List<MaintenanceItem> items;
}

import 'dart:typed_data';

import 'api_contract.dart';

const maxVisitMediaBytes = 10 * 1024 * 1024;

class VisitMedia {
  VisitMedia.fromJson(Map<String, Object?> json, String expectedVisit)
      : id = DecimalId(_string(json, 'id')).value,
        version = DecimalId(_string(json, 'version')).value,
        visitId = DecimalId(_string(json, 'visitId')).value,
        operationId = json['operationId'] == null
            ? null
            : DecimalId(_string(json, 'operationId')).value,
        assetId = DecimalId(_string(json, 'assetId')).value,
        mimeType = _string(json, 'mimeType'),
        sizeBytes = _size(json['sizeBytes']),
        sha256 = _string(json, 'sha256'),
        createdAt = parseUtcInstant(_string(json, 'createdAt')) {
    if (visitId != expectedVisit ||
        !{'image/jpeg', 'image/png'}.contains(mimeType) ||
        !RegExp(r'^[0-9a-f]{64}$').hasMatch(sha256)) {
      throw const FormatException('Invalid media response');
    }
  }
  final String id, version, visitId, assetId, mimeType, sha256;
  final String? operationId;
  final int sizeBytes;
  final DateTime createdAt;
}

String _string(Map<String, Object?> json, String key) {
  final value = json[key];
  if (value is! String) throw const FormatException('Invalid media response');
  return value;
}

int _size(Object? value) {
  if (value is! int || value < 1 || value > maxVisitMediaBytes) {
    throw const FormatException('Invalid media size');
  }
  return value;
}

String imageMime(Uint8List bytes) {
  if (bytes.isEmpty || bytes.length > maxVisitMediaBytes) {
    throw const FormatException('Invalid image size');
  }
  if (bytes.length >= 3 &&
      bytes[0] == 0xff &&
      bytes[1] == 0xd8 &&
      bytes[2] == 0xff) {
    return 'image/jpeg';
  }
  if (bytes.length >= 8 &&
      [137, 80, 78, 71, 13, 10, 26, 10]
          .asMap()
          .entries
          .every((e) => bytes[e.key] == e.value)) {
    return 'image/png';
  }
  throw const FormatException('Unsupported image');
}

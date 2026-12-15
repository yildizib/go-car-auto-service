import 'api_contract.dart';

enum IntakeCaptureField { plate, vin, odometer }

class IntakeCaptureValue {
  IntakeCaptureValue(this.field, this.value, this.candidate);
  final IntakeCaptureField field;
  final String value;
  final String? candidate;

  Map<String, Object?> toJson(String? assetId) => {
        'fieldName': field.name,
        'decision': candidate == null
            ? 'manual'
            : candidate == value
                ? 'confirmed'
                : 'corrected',
        'confirmedValue': value,
        if (candidate != null) 'ocrCandidate': candidate,
        if (assetId != null) 'assetId': DecimalId(assetId).value,
      };
}

String? intakeCandidate(IntakeCaptureField field, String text) {
  for (final line in text.split('\n')) {
    final trimmed = line.trim().toUpperCase();
    final match = switch (field) {
      IntakeCaptureField.plate =>
        RegExp(r'^[A-Z0-9][A-Z0-9 -]{2,15}$').hasMatch(trimmed) &&
                RegExp('[A-Z]').hasMatch(trimmed) &&
                RegExp('[0-9]').hasMatch(trimmed)
            ? trimmed
            : null,
      IntakeCaptureField.vin => RegExp(r'\b[A-HJ-NPR-Z0-9]{17}\b')
          .firstMatch(trimmed.replaceAll(RegExp(r'\s+'), ''))
          ?.group(0),
      IntakeCaptureField.odometer =>
        RegExp(r'^(?:ODO\s*)?([0-9]{1,10})(?:\s*KM)?$')
            .firstMatch(trimmed)
            ?.group(1),
    };
    if (match == null) continue;
    if (field != IntakeCaptureField.odometer) return match;
    final value = int.parse(match);
    if (value <= 2147483647) return '$value';
  }
  return null;
}

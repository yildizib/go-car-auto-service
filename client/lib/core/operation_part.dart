import 'api_contract.dart';

class OperationPartInput {
  const OperationPartInput._(this.name, this.code, this.quantity);

  final String name, quantity;
  final String? code;

  static OperationPartInput? parse(String name, String code, String quantity) {
    name = name.trim();
    code = code.trim();
    quantity = quantity.trim();
    if (name.isEmpty ||
        name.runes.length > 120 ||
        code.runes.length > 120 ||
        name.contains('\u0000') ||
        code.contains('\u0000') ||
        !RegExp(r'^[0-9]{1,18}(\.[0-9]{1,6})?$').hasMatch(quantity) ||
        !RegExp('[1-9]').hasMatch(quantity)) {
      return null;
    }
    return OperationPartInput._(name, code.isEmpty ? null : code, quantity);
  }

  Map<String, Object?> toJson() =>
      {'name': name, 'code': code, 'quantity': quantity};
}

class OperationPart {
  OperationPart.fromJson(Map<String, Object?> json, String operation)
      : id = DecimalId(json['id'] as String).value,
        version = DecimalId(json['version'] as String).value,
        value = OperationPartInput.parse(json['name'] as String,
                json['code'] as String? ?? '', json['quantity'] as String) ??
            (throw const FormatException('Invalid part fields')) {
    if (json['operationId'] != operation) {
      throw const FormatException('Part operation mismatch');
    }
  }

  final String id, version;
  final OperationPartInput value;
}

/// Decimal string representation of a positive PostgreSQL bigint.
class DecimalId {
  DecimalId(String value) : value = _validate(value);
  final String value;
  static String _validate(String value) {
    if (!RegExp(r'^[1-9][0-9]*$').hasMatch(value) ||
        value.length > 19 ||
        BigInt.parse(value) > BigInt.parse('9223372036854775807')) {
      throw const FormatException('Invalid identifier');
    }
    return value;
  }
}

/// The API returns UTC instants; display conversion belongs to the client.
DateTime parseUtcInstant(String value) {
  final parts = RegExp(
          r'^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,6}))?Z$')
      .firstMatch(value);
  if (parts == null) throw const FormatException('Invalid UTC timestamp');
  final result = DateTime.tryParse(value);
  if (result == null ||
      !result.isUtc ||
      result.year == 0 ||
      result.year != int.parse(parts[1]!) ||
      result.month != int.parse(parts[2]!) ||
      result.day != int.parse(parts[3]!) ||
      result.hour != int.parse(parts[4]!) ||
      result.minute != int.parse(parts[5]!) ||
      result.second != int.parse(parts[6]!)) {
    throw const FormatException('Invalid UTC timestamp');
  }
  return result;
}

/// Encode the user's selected instant with the device offset, not as an event time.
String appointmentWithOffset(DateTime value) {
  String two(int n) => n.toString().padLeft(2, '0');
  if (value.year < 1 || value.year > 9999) {
    throw const FormatException('Invalid appointment year');
  }
  final offset = value.timeZoneOffset;
  final minutes = offset.inMinutes.abs();
  if (offset.inSeconds % 60 != 0 ||
      minutes > 840 ||
      (minutes == 840 && minutes % 60 != 0)) {
    throw const FormatException('Invalid time zone offset');
  }
  final sign = offset.isNegative ? '-' : '+';
  final suffix =
      value.isUtc ? 'Z' : '$sign${two(minutes ~/ 60)}:${two(minutes % 60)}';
  final fraction = value.millisecond.toString().padLeft(3, '0') +
      (value.microsecond == 0
          ? ''
          : value.microsecond.toString().padLeft(3, '0'));
  return '${value.year.toString().padLeft(4, '0')}-${two(value.month)}-${two(value.day)}T${two(value.hour)}:${two(value.minute)}:${two(value.second)}.$fraction$suffix';
}

class ApiFailure implements Exception {
  const ApiFailure(this.statusCode, this.message, this.requestId, this.path);
  factory ApiFailure.fromJson(Object? json) {
    if (json is! Map) throw const FormatException('Invalid error envelope');
    final status = json['statusCode'];
    final message = json['message'];
    final requestId = json['requestId'];
    final path = json['path'];
    if (status is! int ||
        status < 400 ||
        status > 599 ||
        message is! String ||
        message.isEmpty ||
        requestId is! String ||
        !RegExp(r'^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$')
            .hasMatch(requestId) ||
        path is! String ||
        !path.startsWith('/')) {
      throw const FormatException('Invalid error envelope');
    }
    return ApiFailure(status, message, requestId, path);
  }
  final int statusCode;
  final String message;
  final String requestId;
  final String path;
  bool get isConflict => statusCode == 409;
  bool get isUnauthorized => statusCode == 401;
  bool get isForbidden => statusCode == 403;
}

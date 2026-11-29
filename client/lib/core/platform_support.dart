class SupportSession {
  const SupportSession(this.id, this.tenantId, this.reason, this.createdAt,
      this.expiresAt, this.endedAt);
  final String id, tenantId, reason;
  final DateTime createdAt, expiresAt;
  final DateTime? endedAt;
  bool get ended => endedAt != null;
  bool expired(DateTime now) => !expiresAt.isAfter(now.toUtc());

  factory SupportSession.parse(Object? value) {
    if (value is! Map) throw const FormatException('Invalid support session');
    String field(String key) {
      final v = value[key];
      if (v is! String || v.isEmpty) {
        throw const FormatException('Invalid support session');
      }
      return v;
    }

    DateTime instant(String key) {
      final raw = field(key);
      if (!raw.endsWith('Z')) throw const FormatException('Invalid UTC time');
      final result = DateTime.tryParse(raw);
      if (result == null || !result.isUtc) {
        throw const FormatException('Invalid UTC time');
      }
      return result;
    }

    final id = field('id'), tenant = field('tenantId');
    if (!RegExp(r'^[1-9][0-9]{0,18}$').hasMatch(id) ||
        !RegExp(r'^[1-9][0-9]{0,18}$').hasMatch(tenant)) {
      throw const FormatException('Invalid support identifier');
    }
    final ended = value['endedAt'];
    if (!value.containsKey('endedAt')) {
      throw const FormatException('Invalid support session');
    }
    return SupportSession(id, tenant, field('reason'), instant('createdAt'),
        instant('expiresAt'), ended == null ? null : instant('endedAt'));
  }
}

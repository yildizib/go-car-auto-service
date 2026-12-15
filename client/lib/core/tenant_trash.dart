import 'api_contract.dart';

enum TrashKind {
  customers('customers', ['customer.read', 'customer.delete']),
  vehicles('vehicles', ['vehicle.read', 'vehicle.delete']),
  appointments('appointments', ['appointment.read', 'appointment.delete']),
  roles('roles', ['role.manage']),
  drafts('template-revisions', ['template.manage']),
  operations('operations', ['visit.read', 'operation.void_open']),
  parts('operation-parts', ['visit.read', 'operation.void_open']),
  media('media-links', ['visit.read', 'media.void_open']);

  const TrashKind(this.path, this.permissions);
  final String path;
  final List<String> permissions;
}

class TrashEntry {
  TrashEntry(Map<String, Object?> data)
      : id = DecimalId(data['id'] as String).value,
        version = DecimalId(data['version'] as String).value,
        deletedBy = DecimalId(data['deletedBy'] as String).value,
        deletedAt = parseUtcInstant(data['deletedAt'] as String),
        fields = Map.unmodifiable(data);

  final String id, version, deletedBy;
  final DateTime deletedAt;
  final Map<String, Object?> fields;
}

import 'api_contract.dart';

class Customer {
  Customer.fromJson(Map<String, Object?> json)
      : id = DecimalId(json['id'] as String).value,
        version = DecimalId(json['version'] as String).value,
        kind = json['kind'] as String,
        firstName = json['firstName'] as String?,
        lastName = json['lastName'] as String?,
        organizationName = json['organizationName'] as String?,
        phone = json['phone'] as String?,
        email = json['email'] as String?,
        status = json['status'] as String,
        contacts = (json['contacts'] as List? ?? [])
            .map(
              (x) =>
                  CustomerContact.fromJson(Map<String, Object?>.from(x as Map)),
            )
            .toList(growable: false);
  final String id, version, kind, status;
  final String? firstName, lastName, organizationName, phone, email;
  final List<CustomerContact> contacts;
  String get name => kind == 'organization'
      ? organizationName ?? ''
      : '${firstName ?? ''} ${lastName ?? ''}'.trim();
}

class CustomerContact {
  CustomerContact.fromJson(Map<String, Object?> json)
      : id = DecimalId(json['id'] as String).value,
        version = DecimalId(json['version'] as String).value,
        fullName = json['fullName'] as String,
        phone = json['phone'] as String,
        email = json['email'] as String?,
        isPrimary = json['isPrimary'] as bool;
  final String id, version, fullName, phone;
  final String? email;
  final bool isPrimary;
}

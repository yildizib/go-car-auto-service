class PlatformTenant {
  const PlatformTenant(this.id, this.name, this.status, this.locale);
  final String id, name, status, locale;
  factory PlatformTenant.parse(Object? value) {
    if (value is! Map ||
        value['id'] is! String ||
        !RegExp(r'^[1-9][0-9]{0,18}$').hasMatch(value['id'] as String) ||
        value['name'] is! String ||
        value['status'] is! String ||
        value['defaultLocale'] is! String) {
      throw const FormatException('Invalid tenant');
    }
    return PlatformTenant(
      value['id'] as String,
      value['name'] as String,
      value['status'] as String,
      value['defaultLocale'] as String,
    );
  }
}

class ProvisionedTenant {
  const ProvisionedTenant(this.tenant, this.temporaryPassword);
  final PlatformTenant tenant;
  final String temporaryPassword;
}

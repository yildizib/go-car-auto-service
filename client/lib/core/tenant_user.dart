class TenantUser {
  const TenantUser(this.id, this.displayName, this.status, this.version);
  final String id;
  final String displayName;
  final String status;
  final String version;
}

class TenantUserDetail {
  const TenantUserDetail(this.user, this.roleIds, this.locationIds);
  final TenantUser user;
  final List<String> roleIds;
  final List<String> locationIds;
}

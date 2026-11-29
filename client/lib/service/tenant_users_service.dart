import '../core/tenant_user.dart';
import '../core/api_contract.dart';
import '../facade/tenant_users_facade.dart';

class TenantUserView {
  const TenantUserView(this.id, this.displayName, this.status, this.version);
  final String id;
  final String displayName;
  final String status;
  final String version;
}

class TenantUsersException implements Exception {
  const TenantUsersException(this.statusCode);
  final int? statusCode;
}

class TenantUserDetailView {
  const TenantUserDetailView(this.user, this.roleIds, this.locationIds);
  final TenantUserView user;
  final List<String> roleIds;
  final List<String> locationIds;
}

class TenantUsersService {
  const TenantUsersService(this._facade);
  final TenantUsersFacade _facade;
  Future<T> _run<T>(Future<T> Function() action) async {
    try {
      return await action();
    } on ApiFailure catch (e) {
      throw TenantUsersException(e.statusCode);
    } catch (_) {
      throw const TenantUsersException(null);
    }
  }

  TenantUserView _view(TenantUser user) =>
      TenantUserView(user.id, user.displayName, user.status, user.version);
  Future<Map<String, List<Map<String, String>>>> options(
          String tenant, String location) =>
      _run(() => _facade.options(tenant, location));
  Future<List<TenantUserView>> list(
          String tenant, String location, int offset) =>
      _run(
        () async =>
            (await _facade.list(tenant, location, offset)).map(_view).toList(),
      );
  TenantUser _user(TenantUserView user) =>
      TenantUser(user.id, user.displayName, user.status, user.version);
  Future<TenantUserDetailView> detail(
          String tenant, String location, String id) =>
      _run(() async {
        final data = await _facade.detail(tenant, location, id);
        return TenantUserDetailView(
            _view(data.user), data.roleIds, data.locationIds);
      });
  Future<String> create(
          String tenant, String location, String login, String name) =>
      _run(() => _facade.create(tenant, location, login, name));
  Future<String> reset(String tenant, String location, TenantUserView user) =>
      _run(() => _facade.reset(tenant, location, _user(user)));
  Future<void> assign(String tenant, String location, TenantUserView user,
          String kind, String target, bool granted) =>
      _run(() =>
          _facade.assign(tenant, location, _user(user), kind, target, granted));
  Future<TenantUserView> update(
    String tenant,
    String location,
    TenantUserView user,
    String name,
    String status,
  ) =>
      _run(
        () async => _view(
          await _facade.update(
            tenant,
            location,
            TenantUser(user.id, user.displayName, user.status, user.version),
            name,
            status,
          ),
        ),
      );
}

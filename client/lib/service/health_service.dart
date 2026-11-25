import '../facade/health_facade.dart';

class HealthService {
  const HealthService(this._health);
  final HealthFacade _health;
  Future<bool> isReady() => _health.isReady();
}

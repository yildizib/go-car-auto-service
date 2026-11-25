import '../service/health_service.dart';

class HealthController {
  const HealthController(this._health);
  final HealthService _health;
  Future<bool> isReady() => _health.isReady();
}

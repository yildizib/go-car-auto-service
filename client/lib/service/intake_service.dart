import '../core/api_contract.dart';
import '../core/intake.dart';
import '../core/intake_capture.dart';
import '../facade/intake_facade.dart';
export '../core/intake.dart';
export '../core/intake_capture.dart';

class IntakeException implements Exception {
  const IntakeException(this.statusCode);
  final int statusCode;
}

class IntakeService {
  IntakeService(this._facade);
  final IntakeFacade _facade;
  Future<T> _run<T>(Future<T> Function() action) async {
    try {
      return await action();
    } on ApiFailure catch (e) {
      throw IntakeException(e.statusCode);
    }
  }

  Future<IntakePreview> preview(String tenant, String location, String id) =>
      _run(() => _facade.preview(tenant, location, id));
  Future<IntakeResolution> resolve(String tenant, String location,
          String customerId, String vehicleId) =>
      _run(() => _facade.resolve(tenant, location, customerId, vehicleId));
  Future<IntakeCreated> create(
    String tenant,
    String location,
    Map<String, Object?> body,
  ) =>
      _run(() => _facade.create(tenant, location, body));
  Future<void> confirmCapture(String tenant, String location, String visit,
          IntakeCaptureValue capture, String? assetId) =>
      _run(() =>
          _facade.confirmCapture(tenant, location, visit, capture, assetId));
}

import '../core/intake.dart';
import '../core/intake_capture.dart';
import '../core/api_contract.dart';
import 'staff_auth_facade.dart';
import 'staff_auth_transport.dart';

class IntakeFacade {
  IntakeFacade(this._auth, this._transport);
  final StaffAuthFacade _auth;
  final StaffHttpTransport _transport;
  Future<IntakePreview> preview(
    String tenant,
    String location,
    String id,
  ) async =>
      IntakePreview.fromJson(
        await _auth.authorized(
          (token) => _transport.sendIntake(
            'GET',
            '/api/v1/intake/appointments/$id/preview',
            bearer: token,
            tenantId: tenant,
            locationId: location,
          ),
        ),
      );
  Future<IntakeResolution> resolve(
    String tenant,
    String location,
    String customerId,
    String vehicleId,
  ) async {
    final customer = DecimalId(customerId).value;
    final vehicle = DecimalId(vehicleId).value;
    return IntakeResolution.fromJson(await _auth.authorized(
      (token) => _transport.sendIntake(
        'GET',
        '/api/v1/intake/preview?customerId=$customer&vehicleId=$vehicle',
        bearer: token,
        tenantId: tenant,
        locationId: location,
      ),
    ));
  }

  Future<IntakeCreated> create(
    String tenant,
    String location,
    Map<String, Object?> body,
  ) =>
      _auth.authorizedOnce(
        (token) async => IntakeCreated.fromJson(await _transport.sendIntake(
          'POST',
          '/api/v1/intake',
          bearer: token,
          tenantId: tenant,
          locationId: location,
          body: body,
        )),
      );
  Future<void> confirmCapture(String tenant, String location, String visit,
      IntakeCaptureValue capture, String? assetId) async {
    final id = DecimalId(visit).value;
    final input = capture.toJson(assetId);
    final response = await _auth.authorizedOnce((token) =>
        _transport.sendIntake('POST', '/api/v1/intake/$id/captures',
            bearer: token,
            tenantId: tenant,
            locationId: location,
            body: input));
    final captureId = response['id'];
    final actor = response['createdBy'];
    final createdAt = response['createdAt'];
    if (response['visitId'] != id ||
        response['fieldName'] != capture.field.name ||
        response['confirmedValue'] != capture.value ||
        response['decision'] != input['decision'] ||
        response['ocrCandidate'] != capture.candidate ||
        response['assetId'] != assetId ||
        captureId is! String ||
        actor is! String ||
        createdAt is! String) {
      throw const FormatException('Capture confirmation mismatch');
    }
    DecimalId(captureId);
    DecimalId(actor);
    parseUtcInstant(createdAt);
  }
}

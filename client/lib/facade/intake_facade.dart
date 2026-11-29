import '../core/intake.dart';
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
}

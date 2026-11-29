import '../core/appointment.dart';
import 'staff_auth_facade.dart';
import 'staff_auth_transport.dart';

class AppointmentFacade {
  AppointmentFacade(this._auth, this._transport);
  final StaffAuthFacade _auth;
  final StaffHttpTransport _transport;
  Future<Map<String, Object?>> request(
          String method, String path, String tenant, String location,
          {Map<String, Object?>? body}) =>
      _auth.authorized((token) => _transport.sendAppointment(method, path,
          bearer: token, tenantId: tenant, locationId: location, body: body));
  Future<List<Appointment>> list(String tenant, String location,
      {String? locationId, String? from, String? to, int offset = 0}) async {
    final uri = Uri(path: '/api/v1/appointments', queryParameters: {
      'limit': '25',
      'offset': '$offset',
      if (locationId != null) 'locationId': locationId,
      if (from != null) 'from': from,
      if (to != null) 'to': to,
    });
    final data = await request('GET', uri.toString(), tenant, location);
    return (data['items'] as List)
        .map((item) =>
            Appointment.fromJson(Map<String, Object?>.from(item as Map)))
        .toList(growable: false);
  }

  Future<Appointment> detail(String tenant, String location, String id) async =>
      Appointment.fromJson(
          await request('GET', '/api/v1/appointments/$id', tenant, location));
}

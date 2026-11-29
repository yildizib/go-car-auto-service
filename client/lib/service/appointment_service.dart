import '../core/api_contract.dart';
import '../core/appointment.dart';
import '../facade/appointment_facade.dart';
export '../core/appointment.dart';
export '../core/api_contract.dart' show appointmentWithOffset;

class AppointmentException implements Exception {
  const AppointmentException(this.statusCode);
  final int statusCode;
}

class AppointmentService {
  AppointmentService(this._facade);
  final AppointmentFacade _facade;
  Future<T> _run<T>(Future<T> Function() action) async {
    try {
      return await action();
    } on ApiFailure catch (error) {
      throw AppointmentException(error.statusCode);
    }
  }

  Future<List<Appointment>> list(String tenant, String location,
          {String? locationId, String? from, String? to, int offset = 0}) =>
      _run(() => _facade.list(tenant, location,
          locationId: locationId, from: from, to: to, offset: offset));
  Future<Appointment> detail(String tenant, String location, String id) =>
      _run(() => _facade.detail(tenant, location, id));
  Future<Map<String, Object?>> write(String method, String path, String tenant,
          String location, Map<String, Object?> body) =>
      _run(() => _facade.request(method, path, tenant, location, body: body));
}

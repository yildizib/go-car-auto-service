import 'package:flutter/foundation.dart';

import '../service/intake_service.dart';
import '../service/intake_camera_service.dart';
import '../service/customer_service.dart';
import '../service/vehicle_service.dart';
import 'staff_context_controller.dart';
import 'visit_media_controller.dart';

export '../service/intake_service.dart' show IntakeCaptureField;

enum IntakeError {
  invalid,
  notFound,
  sessionExpired,
  forbidden,
  conflict,
  captureMismatch,
  unknownOutcome,
  unavailable,
}

class IntakeController extends ChangeNotifier {
  IntakeController(
    this._service,
    this._customers,
    this._vehicles,
    this._context, {
    this.media,
    this.camera,
  }) {
    _context.addListener(_changed);
  }
  final IntakeService _service;
  final CustomerService _customers;
  final VehicleService _vehicles;
  final StaffContextController _context;
  final VisitMediaController? media;
  final IntakeCameraService? camera;
  final _captures = <IntakeCaptureField,
      ({IntakeCaptureValue value, SelectedImage? image})>{};
  Iterable<IntakeCaptureField> get capturedFields => _captures.keys;
  String? capturedValue(IntakeCaptureField field) =>
      _captures[field]?.value.value;
  bool get hasPendingCaptures => _captures.isNotEmpty;
  bool confirmingCaptures = false;
  bool _canConfirmCapture = false, _canPhotograph = false;
  bool get canPhotograph => camera != null && _canPhotograph;
  IntakePreview? preview;
  IntakeResolution? resolution;
  List<Customer> customers = [];
  List<Vehicle> vehicles = [];
  String? customerId, vehicleId, createdId;
  IntakeError? error;
  bool busy = false, mutating = false, uncertain = false, direct = false;
  int revision = 0, _generation = 0;
  bool _disposed = false;
  String get tenantName => _context.selection?.tenant.name ?? '—';
  String get locationName => _context.selection?.location.name ?? '—';
  String? get locationId => _context.selection?.location.id;
  String? _customerName, _vehiclePlate;
  String get selectedCustomerLabel => _customerName ?? customerId ?? '—';
  String get selectedVehicleLabel => _vehiclePlate ?? vehicleId ?? '—';
  void _changed() {
    _generation++;
    preview = null;
    resolution = null;
    customers = [];
    vehicles = [];
    customerId = null;
    vehicleId = null;
    _customerName = null;
    _vehiclePlate = null;
    _captures.clear();
    error = null;
    createdId = null;
    uncertain = false;
    direct = false;
    busy = false;
    revision++;
    notifyListeners();
  }

  void reset() {
    if (mutating) return;
    _changed();
    media?.clear();
  }

  @override
  void dispose() {
    _disposed = true;
    _generation++;
    _context.removeListener(_changed);
    media?.dispose();
    super.dispose();
  }

  Future<bool> _run(
    Future<void> Function(String, String, int) work, {
    bool mutation = false,
  }) async {
    final selection = _context.selection;
    if (selection == null ||
        mutating ||
        (mutation && (busy || uncertain || createdId != null))) {
      return false;
    }
    final generation = ++_generation;
    busy = true;
    if (mutation) mutating = true;
    error = null;
    notifyListeners();
    try {
      await work(selection.tenant.id, selection.location.id, generation);
      return generation == _generation &&
          identical(_context.selection, selection);
    } catch (e) {
      if (generation != _generation) return false;
      final status = switch (e) {
        IntakeException() => e.statusCode,
        CustomerException() => e.statusCode,
        VehicleException() => e.statusCode,
        _ => 0,
      };
      if (status == 401 || status == 403) {
        media?.clear();
        preview = null;
        resolution = null;
        customers = [];
        vehicles = [];
        customerId = null;
        vehicleId = null;
        _customerName = null;
        _vehiclePlate = null;
        _captures.clear();
        revision++;
      }
      if (mutation && (status == 0 || status >= 500)) uncertain = true;
      if (mutation && status == 409) {
        preview = null;
        uncertain = true;
      }
      if (mutation && status == 404) resolution = null;
      error = switch (status) {
        400 => IntakeError.invalid,
        404 => IntakeError.notFound,
        401 => IntakeError.sessionExpired,
        403 => IntakeError.forbidden,
        409 => IntakeError.conflict,
        _ => mutation ? IntakeError.unknownOutcome : IntakeError.unavailable,
      };
    } finally {
      if (mutation) mutating = false;
      if (generation == _generation) busy = false;
      if (!_disposed && (generation == _generation || mutation)) {
        notifyListeners();
      }
    }
    return false;
  }

  bool _valid(String t, String l, int g) =>
      g == _generation &&
      _context.selection?.tenant.id == t &&
      _context.selection?.location.id == l;

  Future<bool> resolveForReview() async {
    final customer = customerId, vehicle = vehicleId;
    if (customer == null || vehicle == null || busy || mutating) return false;
    resolution = null;
    var resolved = false;
    final success = await _run((t, l, g) async {
      final value = await _service.resolve(t, l, customer, vehicle);
      if (!_valid(t, l, g) || customerId != customer || vehicleId != vehicle) {
        return;
      }
      if (value.customerId != customer ||
          value.vehicleId != vehicle ||
          value.locationId != l) {
        throw const FormatException('Intake preview mismatch');
      }
      resolution = value;
      resolved = true;
    });
    return success && resolved;
  }

  Future<bool> loadPreview(String id) => _run((t, l, g) async {
        final value = await _service.preview(t, l, id);
        if (value.appointmentId != id) {
          throw const FormatException('Appointment mismatch');
        }
        if (_valid(t, l, g)) {
          preview = value;
          customerId = value.customerId;
          vehicleId = value.vehicleId;
          _customerName = null;
          _vehiclePlate = null;
        }
      });
  void useDirect() {
    direct = true;
    notifyListeners();
  }

  void setCaptureAccess({required bool confirm, required bool photograph}) {
    _canConfirmCapture = confirm;
    _canPhotograph = confirm && photograph;
    if (!_canConfirmCapture) {
      _captures.clear();
    } else if (!_canPhotograph) {
      _captures.removeWhere((_, draft) => draft.image != null);
    }
  }

  Future<void> findCustomers(String query) async {
    await _run((t, l, g) async {
      final data = await _customers.search(t, l, query);
      if (_valid(t, l, g)) customers = data;
    });
  }

  Future<void> findVehicles(String query) async {
    await _run((t, l, g) async {
      final data = await _vehicles.search(t, l, query);
      if (_valid(t, l, g)) vehicles = data;
    });
  }

  void chooseCustomer(String id) {
    if (!mutating) {
      resolution = null;
      customerId = id;
      _customerName = null;
      for (final customer in customers) {
        if (customer.id == id) {
          _customerName = '${customer.name} #$id';
          break;
        }
      }
      notifyListeners();
    }
  }

  void chooseVehicle(String id) {
    if (!mutating) {
      resolution = null;
      vehicleId = id;
      _vehiclePlate = null;
      for (final vehicle in vehicles) {
        if (vehicle.id == id) {
          _vehiclePlate = '${vehicle.plate} #$id';
          break;
        }
      }
      notifyListeners();
    }
  }

  Future<({Uint8List bytes, String? candidate})?> photograph(
      IntakeCaptureField field) async {
    final selection = _context.selection;
    final previousRevision = revision;
    ({Uint8List bytes, String? candidate})? photo;
    if (!canPhotograph || busy || createdId != null) return null;
    await _run((_, __, ___) async {
      photo = await _context.duringCamera(() => camera!.photograph(field));
    });
    return previousRevision == revision &&
            identical(selection, _context.selection)
        ? photo
        : null;
  }

  bool stageCapture(IntakeCaptureField field, String confirmed,
      String? candidate, Uint8List bytes) {
    final gallery = media;
    if (!canPhotograph ||
        gallery == null ||
        createdId != null ||
        _captures.containsKey(field)) {
      return false;
    }
    try {
      final image = gallery.add(bytes);
      _captures[field] = (
        value: IntakeCaptureValue(field, confirmed.trim(), candidate),
        image: image,
      );
      notifyListeners();
      return true;
    } on FormatException {
      error = IntakeError.invalid;
      notifyListeners();
      return false;
    }
  }

  void discardCapture(IntakeCaptureField field) {
    if (createdId != null) return;
    final image = _captures.remove(field)?.image;
    if (image != null) media?.remove(image);
    notifyListeners();
  }

  bool _capturesMatch(Map<String, Object?> values) {
    if (camera == null) return true;
    final actual = _intakeValues(values);
    for (final entry in _captures.entries) {
      final image = entry.value.image;
      if (actual[entry.key] != entry.value.value.value ||
          (image != null && media?.selected.contains(image) != true)) {
        error = IntakeError.captureMismatch;
        notifyListeners();
        return false;
      }
    }
    return true;
  }

  Map<IntakeCaptureField, String?> _intakeValues(Map<String, Object?> values) =>
      {
        IntakeCaptureField.plate: resolution?.plate,
        IntakeCaptureField.vin: resolution?.vin,
        IntakeCaptureField.odometer: values['odometerKm']?.toString(),
      };

  Future<void> confirmCaptures({bool retryUploads = true}) async {
    final visit = createdId;
    final scope = _context.selection;
    if (visit == null ||
        scope == null ||
        !_canConfirmCapture ||
        confirmingCaptures ||
        _captures.isEmpty) {
      return;
    }
    confirmingCaptures = true;
    notifyListeners();
    try {
      await _run((tenant, location, generation) async {
        for (final entry in List.of(_captures.entries)) {
          final draft = entry.value;
          if (!_valid(tenant, location, generation) ||
              !_canConfirmCapture ||
              !_captures.containsKey(entry.key)) {
            return;
          }
          final image = draft.image;
          if (image != null && image.uploadedAssetId == null) {
            if (!retryUploads) throw const IntakeException(0);
            await media?.upload(visit, image);
            if (!_valid(tenant, location, generation) || !_canPhotograph) {
              return;
            }
            if (image.uploadedAssetId == null) throw const IntakeException(0);
          }
          await _service.confirmCapture(
              tenant, location, visit, draft.value, image?.uploadedAssetId);
          if (_valid(tenant, location, generation)) _captures.remove(entry.key);
        }
      });
    } finally {
      confirmingCaptures = false;
      if (!_disposed) notifyListeners();
    }
  }

  Future<bool> create(Map<String, Object?> values) async {
    if (media?.picking ?? false) return false;
    final p = preview;
    final customer = customerId, vehicle = vehicleId;
    final appointment = p != null && !direct ? p.appointmentId : null;
    if (customerId == null ||
        vehicleId == null ||
        resolution == null ||
        resolution!.customerId != customerId ||
        resolution!.vehicleId != vehicleId ||
        resolution!.locationId != locationId ||
        (p != null &&
            !direct &&
            (!p.canConvert || p.locationId != locationId))) {
      return false;
    }
    if (!_capturesMatch(values)) return false;
    final created = await _run((t, l, g) async {
      final result = await _service.create(t, l, {
        ...values,
        'customerId': customer,
        'vehicleId': vehicle,
        if (p != null && !direct) ...{
          'appointmentId': p.appointmentId,
          'appointmentVersion': p.version,
        },
      });
      if (!_valid(t, l, g)) return;
      if (result.locationId != l ||
          result.customerId != customer ||
          result.vehicleId != vehicle ||
          result.appointmentId != appointment) {
        throw const FormatException('Created visit mismatch');
      }
      createdId = result.id;
      if (camera != null && _canConfirmCapture) {
        for (final entry in _intakeValues(values).entries) {
          final value = entry.value;
          if (value != null) {
            _captures.putIfAbsent(
                entry.key,
                () => (
                      value: IntakeCaptureValue(entry.key, value, null),
                      image: null,
                    ));
          }
        }
      }
    }, mutation: true);
    final visit = createdId;
    if (created && visit != null && media != null) {
      for (final image in List<SelectedImage>.of(media!.selected)) {
        if (createdId != visit) break;
        await media!.upload(visit, image);
      }
    }
    if (created && createdId == visit) {
      await confirmCaptures(retryUploads: false);
    }
    return created;
  }
}

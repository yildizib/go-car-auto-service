import 'dart:typed_data';

import '../core/intake_capture.dart';
import '../facade/media_picker_facade.dart';

class IntakeCameraService {
  IntakeCameraService({MediaPickerFacade? picker})
      : _picker = picker ?? MediaPickerFacade();

  final MediaPickerFacade _picker;

  Future<({Uint8List bytes, String? candidate})?> photograph(
      IntakeCaptureField field) async {
    final photo = await _picker.capture();
    if (photo == null) return null;
    return (bytes: photo.bytes, candidate: intakeCandidate(field, photo.text));
  }
}

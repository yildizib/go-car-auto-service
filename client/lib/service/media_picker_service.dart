import 'dart:typed_data';

import '../facade/media_picker_facade.dart';

class MediaPickerService {
  MediaPickerService({MediaPickerFacade? facade})
      : _facade = facade ?? MediaPickerFacade();
  final MediaPickerFacade _facade;

  Future<Uint8List?> pick() => _facade.pick();
}

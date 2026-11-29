import 'dart:typed_data';

import 'package:image_picker/image_picker.dart';

import '../core/visit_media.dart';

class MediaPickerFacade {
  MediaPickerFacade({ImagePicker? picker}) : _picker = picker ?? ImagePicker();
  final ImagePicker _picker;

  Future<Uint8List?> pick() async {
    final file = await _picker.pickImage(source: ImageSource.gallery);
    if (file == null) return null;
    if (await file.length() > maxVisitMediaBytes) {
      throw const FormatException('Image too large');
    }
    final builder = BytesBuilder(copy: false);
    var length = 0;
    await for (final chunk in file.openRead()) {
      length += chunk.length;
      if (length > maxVisitMediaBytes) {
        throw const FormatException('Image too large');
      }
      builder.add(chunk);
    }
    final bytes = builder.takeBytes();
    imageMime(bytes);
    return bytes;
  }
}

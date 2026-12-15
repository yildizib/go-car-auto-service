import 'dart:typed_data';

import 'package:image_picker/image_picker.dart';

import '../core/visit_media.dart';

class MediaPickerFacade {
  MediaPickerFacade(
      {ImagePicker? picker, Future<String?> Function(String)? recognize})
      : _picker = picker ?? ImagePicker(),
        _recognize = recognize;
  final ImagePicker _picker;
  final Future<String?> Function(String)? _recognize;

  Future<Uint8List?> pick() async {
    final file = await _picker.pickImage(source: ImageSource.gallery);
    return file == null ? null : _read(file);
  }

  Future<({Uint8List bytes, String text})?> capture() async {
    final file = await _picker.pickImage(
      source: ImageSource.camera,
      maxWidth: 2400,
      maxHeight: 2400,
      imageQuality: 90,
    );
    if (file == null) return null;
    final bytes = await _read(file);
    final text = await _recognize?.call(file.path) ?? '';
    return (bytes: bytes, text: text);
  }

  Future<Uint8List> _read(XFile file) async {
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

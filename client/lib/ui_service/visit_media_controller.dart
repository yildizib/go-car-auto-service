import 'dart:math';
import 'package:flutter/foundation.dart';

import '../service/visit_media_service.dart';
import '../service/media_picker_service.dart';
import 'staff_context_controller.dart';

export '../service/visit_media_service.dart' show VisitMedia;

enum MediaUploadState { selected, uploading, uploaded, failed, unknown }

class SelectedImage {
  SelectedImage(this.bytes, this.key);
  final Uint8List bytes;
  final String key;
  MediaUploadState state = MediaUploadState.selected;
  int? statusCode;
  String? uploadedAssetId;
}

String _uuid() {
  final random = Random.secure();
  final b = List<int>.generate(16, (_) => random.nextInt(256));
  b[6] = (b[6] & 15) | 64;
  b[8] = (b[8] & 63) | 128;
  final hex = b.map((n) => n.toRadixString(16).padLeft(2, '0')).join();
  return '${hex.substring(0, 8)}-${hex.substring(8, 12)}-${hex.substring(12, 16)}-${hex.substring(16, 20)}-${hex.substring(20)}';
}

class VisitMediaController extends ChangeNotifier {
  VisitMediaController(this._service, this._context,
      {MediaPickerService? picker, this.selectionLimit = maxSelectedImages})
      : _picker = picker ?? MediaPickerService() {
    _context.addListener(clear);
  }
  final VisitMediaService _service;
  final StaffContextController _context;
  final MediaPickerService _picker;
  final int selectionLimit;
  // At most three selected files and 10 MiB combined, plus one picker result.
  static const maxSelectedImages = 3;
  static const maxSelectedBytes = 10 * 1024 * 1024;
  final List<SelectedImage> selected = [];
  List<VisitMedia> items = [];
  Uint8List? viewedImage;
  String? viewedId;
  bool loading = false, viewing = false, picking = false;
  bool get uploading =>
      selected.any((image) => image.state == MediaUploadState.uploading);
  int? error;
  String? _galleryVisit;
  bool _canRead = true, _canWrite = true;
  bool galleryIsFor(String visit) => _galleryVisit == visit;
  int _generation = 0, _galleryGeneration = 0;
  bool _disposed = false;

  void setAccess({required bool read, required bool write}) {
    if (_canRead == read && _canWrite == write) return;
    _canRead = read;
    _canWrite = read && write;
    if (!_canWrite) {
      _generation++;
      selected.clear();
    }
    if (!_canRead) clearGallery();
    if (!_disposed) notifyListeners();
  }

  void clearGallery({bool notify = true}) {
    _galleryGeneration++;
    items = [];
    viewedImage = null;
    viewedId = null;
    _galleryVisit = null;
    loading = false;
    viewing = false;
    error = null;
    if (notify && !_disposed) notifyListeners();
  }

  void clear() {
    _generation++;
    selected.clear();
    clearGallery();
  }

  SelectedImage add(Uint8List bytes) {
    if (!_canWrite ||
        _context.selection == null ||
        selected.length >= selectionLimit ||
        selected.fold<int>(0, (sum, image) => sum + image.bytes.length) +
                bytes.length >
            maxSelectedBytes) {
      throw const FormatException('Selection limit exceeded');
    }
    imageMime(bytes);
    error = null;
    final image = SelectedImage(Uint8List.fromList(bytes), _uuid());
    selected.add(image);
    notifyListeners();
    return image;
  }

  Future<void> pick() async {
    if (!_canWrite ||
        _context.selection == null ||
        picking ||
        selected.length >= selectionLimit) {
      return;
    }
    final generation = _generation;
    picking = true;
    notifyListeners();
    try {
      final bytes = await _picker.pick();
      if (bytes != null &&
          generation == _generation &&
          _context.selection != null &&
          _canWrite) {
        add(bytes);
      }
    } catch (_) {
      if (generation == _generation) {
        error = 0;
        notifyListeners();
      }
    } finally {
      picking = false;
      if (!_disposed) notifyListeners();
    }
  }

  void remove(SelectedImage image) {
    if (_canWrite && image.state == MediaUploadState.selected) {
      selected.remove(image);
      notifyListeners();
    }
  }

  void removeUploaded() {
    selected.removeWhere((image) => image.state == MediaUploadState.uploaded);
    notifyListeners();
  }

  Future<void> upload(String visit, SelectedImage image) async {
    await _upload(
        visit,
        image,
        (tenant, location) =>
            _service.upload(tenant, location, visit, image.bytes, image.key));
  }

  Future<VisitMedia?> uploadFree(String visit, SelectedImage image,
          String title, OperationMediaService media) =>
      _upload(
          visit,
          image,
          (tenant, location) => media.createFree(
              tenant, location, visit, title, image.bytes, image.key));

  Future<VisitMedia?> _upload(String visit, SelectedImage image,
      Future<VisitMedia> Function(String, String) send) async {
    final selection = _context.selection;
    if (selection == null ||
        !_canWrite ||
        uploading ||
        !selected.contains(image) ||
        image.state == MediaUploadState.uploading ||
        image.state == MediaUploadState.uploaded) {
      return null;
    }
    final generation = _generation;
    image.state = MediaUploadState.uploading;
    image.statusCode = null;
    notifyListeners();
    try {
      final result = await send(selection.tenant.id, selection.location.id);
      if (generation != _generation || _disposed) return null;
      image.state = MediaUploadState.uploaded;
      image.uploadedAssetId = result.assetId;
      // The gallery is loaded separately and never trusts upload state as a list.
      notifyListeners();
      return result;
    } catch (e) {
      if (generation != _generation || _disposed) return null;
      final status = e is VisitMediaException ? e.statusCode : 0;
      image.statusCode = status;
      image.state = status == 0 || status >= 500
          ? MediaUploadState.unknown
          : MediaUploadState.failed;
      if (status == 401 || status == 403) {
        clear();
        return null;
      }
    }
    if (!_disposed && generation == _generation) notifyListeners();
    return null;
  }

  Future<void> load(String visit) async {
    final selection = _context.selection;
    if (selection == null || !_canRead) return;
    final generation = ++_galleryGeneration;
    items = [];
    viewedImage = null;
    viewedId = null;
    viewing = false;
    _galleryVisit = visit;
    loading = true;
    error = null;
    notifyListeners();
    try {
      final list = await _service.list(
          selection.tenant.id, selection.location.id, visit);
      if (generation != _galleryGeneration) return;
      items = list;
    } catch (e) {
      if (generation != _galleryGeneration) return;
      error = e is VisitMediaException ? e.statusCode : 0;
      if (error == 401 || error == 403) {
        clear();
        return;
      }
    } finally {
      if (generation == _galleryGeneration) {
        loading = false;
        if (!_disposed) notifyListeners();
      }
    }
  }

  Future<void> view(String visit, VisitMedia item) async {
    final selection = _context.selection;
    if (!_canRead ||
        selection == null ||
        _galleryVisit != visit ||
        !items.contains(item)) {
      return;
    }
    final generation = ++_galleryGeneration;
    loading = false;
    viewedImage = null;
    viewedId = item.id;
    viewing = true;
    error = null;
    notifyListeners();
    try {
      final bytes = await _service.content(
          selection.tenant.id, selection.location.id, visit, item);
      if (generation != _galleryGeneration) return;
      viewedImage = bytes;
    } catch (e) {
      if (generation != _galleryGeneration) return;
      error = e is VisitMediaException ? e.statusCode : 0;
      if (error == 401 || error == 403) {
        clear();
        return;
      }
    } finally {
      if (generation == _galleryGeneration) {
        viewing = false;
        if (!_disposed) notifyListeners();
      }
    }
  }

  @override
  void dispose() {
    _disposed = true;
    _context.removeListener(clear);
    clear();
    super.dispose();
  }
}

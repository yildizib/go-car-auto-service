import 'package:flutter/foundation.dart';

import '../service/media_picker_service.dart';
import '../service/visit_media_service.dart';
import 'staff_context_controller.dart';
import 'visit_media_controller.dart';

export '../service/visit_media_service.dart' show VisitMedia;

class OperationMediaController extends ChangeNotifier {
  OperationMediaController(
      this._service, this._context, this.visit, this.operation,
      {this.onSaved, MediaPickerService? picker})
      : gallery = VisitMediaController(
          operation == null ? _service : _service.gallery(operation),
          _context,
          picker: picker,
          selectionLimit:
              operation == null ? 1 : VisitMediaController.maxSelectedImages,
        ),
        sources = VisitMediaController(_service, _context) {
    _context.addListener(_contextChanged);
    sources.setAccess(read: true, write: false);
  }

  final OperationMediaService _service;
  final StaffContextController _context;
  final String visit;
  final String? operation;
  final VisitMediaController gallery, sources;
  final VoidCallback? onSaved;
  bool busy = false, _disposed = false;
  int? error;
  int _generation = 0;

  void _contextChanged() {
    _generation++;
    error = null;
    busy = false;
    if (!_disposed) notifyListeners();
  }

  Future<String?> createFree(SelectedImage image, String title) async {
    final result = await gallery.uploadFree(visit, image, title, _service);
    if (_disposed || result == null) return null;
    onSaved?.call();
    return result.operationId;
  }

  Future<void> uploadSelected() async {
    if (busy || gallery.uploading || operation == null) return;
    final generation = _generation;
    await _run(() async {
      for (final image in List.of(gallery.selected)) {
        if (_disposed || generation != _generation) return;
        if (image.state == MediaUploadState.uploaded) continue;
        await gallery.upload(visit, image);
        if (_disposed || generation != _generation) return;
        if (image.state == MediaUploadState.uploaded) onSaved?.call();
      }
      gallery.removeUploaded();
      await gallery.load(visit);
    });
  }

  Future<void> addLink(VisitMedia item) =>
      _change((t, l, o) => _service.link(t, l, visit, o, item.id));

  Future<void> voidLink(VisitMedia item) =>
      _change((t, l, o) => _service.voidLink(t, l, visit, o, item));

  Future<void> _change(
      Future<void> Function(String, String, String) send) async {
    final selection = _context.selection;
    final target = operation;
    if (selection == null || target == null || busy) return;
    final generation = _generation;
    await _run(() async {
      await send(selection.tenant.id, selection.location.id, target);
      if (_disposed || generation != _generation) return;
      onSaved?.call();
      await gallery.load(visit);
    });
  }

  Future<void> _run(Future<void> Function() action) async {
    final generation = _generation;
    busy = true;
    error = null;
    notifyListeners();
    try {
      await action();
    } on VisitMediaException catch (failure) {
      if (!_disposed && generation == _generation) {
        error = failure.statusCode;
        if (error == 401 || error == 403) {
          gallery.clear();
          sources.clear();
        }
      }
    } catch (_) {
      if (!_disposed && generation == _generation) error = 0;
    } finally {
      if (!_disposed && generation == _generation) {
        busy = false;
        notifyListeners();
      }
    }
  }

  @override
  void dispose() {
    _disposed = true;
    _context.removeListener(_contextChanged);
    gallery.dispose();
    sources.dispose();
    super.dispose();
  }
}

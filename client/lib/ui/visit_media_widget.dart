import 'package:material_ui/material_ui.dart';
import 'dart:typed_data';

import '../ui_service/visit_media_controller.dart';

String _text(BuildContext context, String en, String tr, String es) =>
    switch (Localizations.localeOf(context).languageCode) {
      'tr' => tr,
      'es' => es,
      _ => en,
    };

/// Uses authenticated binary reads; never constructs a public image URL.
// Bypass Flutter's global image cache for private image bytes.
class _PrivateImage extends MemoryImage {
  const _PrivateImage(super.bytes);

  @override
  void resolveStreamForKey(ImageConfiguration configuration, ImageStream stream,
      MemoryImage key, ImageErrorListener handleError) {
    if (stream.completer == null) {
      stream.setCompleter(loadImage(
          key, PaintingBinding.instance.instantiateImageCodecWithSize));
    }
  }
}

Widget _image(BuildContext context, Uint8List bytes,
        {double? width, required double height, required String label}) =>
    Image(
      image: _PrivateImage(bytes),
      width: width,
      height: height,
      fit: BoxFit.contain,
      semanticLabel: label,
      errorBuilder: (context, error, stack) => Semantics(
          liveRegion: true,
          child: Text(_text(context, 'Image cannot be displayed.',
              'Görsel görüntülenemiyor.', 'No se puede mostrar la imagen.'))),
    );

class VisitMediaGallery extends StatefulWidget {
  const VisitMediaGallery(
      {super.key,
      required this.controller,
      required this.visitId,
      this.actions});
  final VisitMediaController controller;
  final String visitId;
  final Widget? Function(VisitMedia)? actions;

  @override
  State<VisitMediaGallery> createState() => _VisitMediaGalleryState();
}

class _VisitMediaGalleryState extends State<VisitMediaGallery> {
  @override
  void didUpdateWidget(VisitMediaGallery oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.controller != widget.controller ||
        oldWidget.visitId != widget.visitId) {
      oldWidget.controller.clearGallery(notify: false);
    }
  }

  @override
  void dispose() {
    widget.controller.clearGallery(notify: false);
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => ListenableBuilder(
        listenable: widget.controller,
        builder: (context, _) {
          final controller = widget.controller, visitId = widget.visitId;
          return Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              TextButton(
                onPressed: () => controller.load(visitId),
                child: Text(_text(
                    context,
                    'Load visit images',
                    'Servis görsellerini yükle',
                    'Cargar imágenes de la visita')),
              ),
              if (controller.loading) const LinearProgressIndicator(),
              if (controller.error != null)
                Semantics(
                    liveRegion: true,
                    child: Text(_text(
                        context,
                        'Images unavailable.',
                        'Görseller kullanılamıyor.',
                        'Imágenes no disponibles.'))),
              if (controller.galleryIsFor(visitId)) ...[
                if (!controller.loading &&
                    controller.items.isEmpty &&
                    controller.error == null)
                  Text(_text(context, 'No images.', 'Görsel yok.',
                      'No hay imágenes.')),
                for (final item in controller.items)
                  Wrap(children: [
                    TextButton(
                      onPressed: () => controller.view(visitId, item),
                      child: Text(
                          '${_text(context, 'View image', 'Görseli göster', 'Ver imagen')} #${item.id}'),
                    ),
                    if (widget.actions?.call(item) case final action?) action,
                  ]),
                if (controller.viewing) const LinearProgressIndicator(),
                if (controller.viewedImage case final bytes?)
                  _image(context, bytes,
                      height: 180,
                      label: _text(context, 'Visit image', 'Servis görseli',
                          'Imagen de la visita')),
              ],
            ],
          );
        },
      );
}

class IntakeMediaSelection extends StatelessWidget {
  const IntakeMediaSelection(
      {super.key,
      required this.controller,
      required this.enabled,
      this.visitId});
  final VisitMediaController controller;
  final bool enabled;
  final String? visitId;

  @override
  Widget build(BuildContext context) => ListenableBuilder(
        listenable: controller,
        builder: (context, _) => Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            if (visitId == null)
              Text(_text(
                  context,
                  'Up to ${controller.selectionLimit} images, 10 MiB total.',
                  'En fazla ${controller.selectionLimit} görsel, toplam 10 MiB.',
                  'Hasta ${controller.selectionLimit} imágenes, 10 MiB en total.')),
            if (visitId == null)
              TextButton(
                onPressed: enabled &&
                        !controller.picking &&
                        controller.selected.length < controller.selectionLimit
                    ? controller.pick
                    : null,
                child: Text(_text(
                    context, 'Add image', 'Görsel ekle', 'Añadir imagen')),
              ),
            if (controller.error != null && visitId == null)
              Semantics(
                  liveRegion: true,
                  child: Text(_text(
                      context,
                      'Could not select image. Maximum ${controller.selectionLimit} JPEG/PNG images, 10 MiB total.',
                      'Görsel seçilemedi. En fazla ${controller.selectionLimit} JPEG/PNG görsel, toplam 10 MiB.',
                      'No se pudo seleccionar la imagen. Máximo ${controller.selectionLimit} imágenes JPEG/PNG, 10 MiB en total.'))),
            for (final image in controller.selected)
              Row(children: [
                _image(context, image.bytes,
                    width: 80,
                    height: 80,
                    label: _text(context, 'Selected image', 'Seçilen görsel',
                        'Imagen seleccionada')),
                const SizedBox(width: 8),
                Expanded(
                    child: Semantics(
                        liveRegion: true,
                        child: Text(switch (image.state) {
                          MediaUploadState.selected => _text(
                              context, 'Selected', 'Seçildi', 'Seleccionada'),
                          MediaUploadState.uploading => _text(context,
                              'Uploading…', 'Yükleniyor…', 'Subiendo…'),
                          MediaUploadState.uploaded =>
                            _text(context, 'Uploaded', 'Yüklendi', 'Subida'),
                          MediaUploadState.failed => _text(
                              context,
                              'Upload failed',
                              'Yükleme başarısız',
                              'Error al subir'),
                          MediaUploadState.unknown => _text(
                              context,
                              'Upload outcome unknown',
                              'Yükleme sonucu bilinmiyor',
                              'Resultado de subida desconocido'),
                        }))),
                if (image.state == MediaUploadState.selected && visitId == null)
                  TextButton(
                      onPressed:
                          enabled ? () => controller.remove(image) : null,
                      child:
                          Text(_text(context, 'Remove', 'Kaldır', 'Eliminar'))),
                if (visitId != null &&
                    (image.state == MediaUploadState.failed ||
                        image.state == MediaUploadState.unknown))
                  TextButton(
                      onPressed: enabled
                          ? () => controller.upload(visitId!, image)
                          : null,
                      child: Text(_text(context, 'Retry image',
                          'Görseli tekrar dene', 'Reintentar imagen'))),
              ]),
          ],
        ),
      );
}

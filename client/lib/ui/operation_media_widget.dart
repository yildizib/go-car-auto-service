import 'package:material_ui/material_ui.dart';

import '../ui_service/maintenance_operation_controller.dart';
import '../ui_service/operation_media_controller.dart';
import '../ui_service/visit_media_controller.dart';
import 'maintenance_copy.dart';
import 'visit_media_widget.dart';

class PhotoOnlyOperation extends StatefulWidget {
  const PhotoOnlyOperation({
    super.key,
    required this.createController,
    required this.onCreated,
    required this.onCancel,
  });

  final OperationMediaController Function() createController;
  final Future<void> Function(String) onCreated;
  final VoidCallback onCancel;

  @override
  State<PhotoOnlyOperation> createState() => _PhotoOnlyOperationState();
}

class _PhotoOnlyOperationState extends State<PhotoOnlyOperation> {
  late final controller = widget.createController();
  final title = TextEditingController();
  String? reviewedTitle;
  bool invalid = false;

  @override
  void dispose() {
    title.dispose();
    controller.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    String copy(MaintenanceCopy key) => maintenanceCopy(context, key);
    final gallery = controller.gallery;
    return ListenableBuilder(
      listenable: gallery,
      builder: (context, _) {
        final image = gallery.selected.firstOrNull;
        final reviewing = reviewedTitle != null && image != null;
        return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text(copy(MaintenanceCopy.photoOnlyOperation)),
          if (!reviewing)
            TextField(
              controller: title,
              decoration: InputDecoration(
                labelText: copy(MaintenanceCopy.title),
                errorText: invalid ? copy(MaintenanceCopy.invalidTitle) : null,
              ),
            )
          else
            Text(reviewedTitle!,
                style: Theme.of(context).textTheme.titleMedium),
          IntakeMediaSelection(controller: gallery, enabled: !reviewing),
          if (!reviewing)
            FilledButton(
              onPressed: image == null
                  ? null
                  : () {
                      final valid = FreeOperationContent.isValid(
                          title.text, FreeOperationContent.titleLimit);
                      setState(() {
                        invalid = !valid;
                        if (valid) reviewedTitle = title.text.trim();
                      });
                    },
              child: Text(copy(MaintenanceCopy.review)),
            )
          else
            Wrap(children: [
              FilledButton(
                onPressed: gallery.uploading ||
                        image.state == MediaUploadState.uploaded
                    ? null
                    : () async {
                        final operation =
                            await controller.createFree(image, reviewedTitle!);
                        if (mounted && operation != null) {
                          await widget.onCreated(operation);
                        }
                      },
                child: Text(copy(MaintenanceCopy.save)),
              ),
              if (image.state == MediaUploadState.selected ||
                  image.state == MediaUploadState.failed)
                TextButton(
                  onPressed: () {
                    if (image.state == MediaUploadState.failed) gallery.clear();
                    setState(() => reviewedTitle = null);
                  },
                  child: Text(copy(MaintenanceCopy.backToEdit)),
                ),
            ]),
          if (!gallery.uploading && image?.state != MediaUploadState.unknown)
            TextButton(
              onPressed: widget.onCancel,
              child: Text(copy(MaintenanceCopy.cancel)),
            ),
        ]);
      },
    );
  }
}

class OperationImages extends StatefulWidget {
  const OperationImages({
    super.key,
    required this.createController,
    required this.canAdd,
    required this.canVoid,
    required this.onImages,
  });
  final OperationMediaController Function() createController;
  final bool canAdd, canVoid;
  final ValueChanged<bool> onImages;

  @override
  State<OperationImages> createState() => _OperationImagesState();
}

class _OperationImagesState extends State<OperationImages> {
  late final controller = widget.createController();
  bool showSources = false;
  String copy(MaintenanceCopy key) => maintenanceCopy(context, key);

  @override
  void initState() {
    super.initState();
    controller.gallery.setAccess(read: true, write: widget.canAdd);
    controller.gallery.addListener(_imagesChanged);
    controller.gallery.load(controller.visit);
  }

  @override
  void didUpdateWidget(OperationImages oldWidget) {
    super.didUpdateWidget(oldWidget);
    controller.gallery.setAccess(read: true, write: widget.canAdd);
  }

  void _imagesChanged() {
    final gallery = controller.gallery;
    if (!gallery.loading) {
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (mounted) widget.onImages(gallery.items.isNotEmpty);
      });
    }
  }

  @override
  void dispose() {
    controller.gallery.removeListener(_imagesChanged);
    controller.dispose();
    super.dispose();
  }

  Future<void> confirmVoid(VisitMedia image) async {
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (context) => AlertDialog(
        title: Text(copy(MaintenanceCopy.voidImage)),
        actions: [
          TextButton(
              onPressed: () => Navigator.pop(context, false),
              child: Text(copy(MaintenanceCopy.cancel))),
          FilledButton(
              onPressed: () => Navigator.pop(context, true),
              child: Text(copy(MaintenanceCopy.voidImage))),
        ],
      ),
    );
    if (mounted && confirmed == true && widget.canVoid) {
      await controller.voidLink(image);
    }
  }

  @override
  Widget build(BuildContext context) => ListenableBuilder(
        listenable: Listenable.merge([controller, controller.gallery]),
        builder: (context, _) {
          final gallery = controller.gallery;
          final disabled = controller.busy || gallery.uploading;
          return Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(copy(MaintenanceCopy.operationImages)),
                if (controller.error != null)
                  Text(copy(controller.error == 409
                      ? MaintenanceCopy.imageConflict
                      : MaintenanceCopy.imageError)),
                VisitMediaGallery(
                  controller: gallery,
                  visitId: controller.visit,
                  actions: widget.canVoid
                      ? (image) => TextButton(
                          onPressed: disabled ? null : () => confirmVoid(image),
                          child: Text(copy(MaintenanceCopy.voidImage)))
                      : null,
                ),
                if (widget.canAdd) ...[
                  IntakeMediaSelection(controller: gallery, enabled: !disabled),
                  if (gallery.selected
                      .any((image) => image.state != MediaUploadState.uploaded))
                    FilledButton(
                        onPressed: disabled ? null : controller.uploadSelected,
                        child:
                            Text(copy(MaintenanceCopy.uploadOperationImages))),
                  TextButton(
                    onPressed: disabled
                        ? null
                        : () => setState(() => showSources = !showSources),
                    child: Text(copy(MaintenanceCopy.linkIntakeImage)),
                  ),
                  if (showSources)
                    VisitMediaGallery(
                      controller: controller.sources,
                      visitId: controller.visit,
                      actions: (image) => TextButton(
                          onPressed:
                              disabled ? null : () => controller.addLink(image),
                          child: Text(copy(MaintenanceCopy.linkImage))),
                    ),
                ],
              ]);
        },
      );
}

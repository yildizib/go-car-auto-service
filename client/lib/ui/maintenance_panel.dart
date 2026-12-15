import 'package:material_ui/material_ui.dart';
import '../ui_service/maintenance_panel_controller.dart';
import 'free_operation_widget.dart';
import 'maintenance_operation_widget.dart';
import 'maintenance_copy.dart';
import 'operation_parts_widget.dart';
import 'operation_media_widget.dart';

class MaintenancePanel extends StatefulWidget {
  const MaintenancePanel({
    super.key,
    required this.createController,
    required this.mileage,
    required this.canCreate,
    this.canCreateFree = false,
    this.canVoidWork = false,
    this.canAddImages = false,
    this.canVoidImages = false,
    required this.canUpdateOperation,
    required this.canUpdateChecklist,
    required this.writable,
  });
  final MaintenancePanelController Function() createController;
  final int? mileage;
  final bool canCreate, canCreateFree, canUpdateOperation, canUpdateChecklist;
  final bool writable;
  final bool canVoidWork;
  final bool canAddImages, canVoidImages;

  @override
  State<MaintenancePanel> createState() => _MaintenancePanelState();
}

class _MaintenancePanelState extends State<MaintenancePanel> {
  late final MaintenancePanelController controller;
  String? _operationWithImages;
  @override
  void initState() {
    super.initState();
    controller = widget.createController();
    controller.loadOperations();
    if (widget.canCreate && widget.writable) controller.loadChoices();
  }

  @override
  void dispose() {
    controller.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    String text(MaintenanceCopy key) => maintenanceCopy(context, key);
    return ListenableBuilder(
      listenable: controller,
      builder: (context, _) {
        final c = controller;
        final operation = c.operation.detail?.operation;
        final media = c.createMedia;
        return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text(text(MaintenanceCopy.operations)),
          if (c.loading || c.operation.busy) const LinearProgressIndicator(),
          if (c.error != null || c.denied)
            Text(
                '${text(MaintenanceCopy.loadOperationsFailed)}: ${c.error ?? c.operation.error ?? c.choiceError}'),
          for (final operation in c.operations)
            ListTile(
              selected: c.operation.selectedOperationId == operation.id,
              title: Text(operation.isFree
                  ? operation.title!
                  : '${text(MaintenanceCopy.maintenance)} #${operation.id}'),
              subtitle: operation.isFree
                  ? Text(
                      '${text(MaintenanceCopy.freeOperation)} · ${operation.note ?? ''}',
                      maxLines: 2,
                      overflow: TextOverflow.ellipsis,
                    )
                  : Text(operation.note ?? ''),
              onTap: c.loading ||
                      c.operation.busy ||
                      c.freeCreateNeedsRefresh ||
                      c.photoCreate
                  ? null
                  : () => c.selectOperation(operation),
            ),
          if (c.freeCreateNeedsRefresh && !c.denied)
            TextButton(
              onPressed: c.loading ? null : c.refreshAfterFreeCreate,
              child: Text(text(MaintenanceCopy.checkOperationList)),
            ),
          if (widget.writable &&
              !c.denied &&
              !c.freeCreateNeedsRefresh &&
              !c.photoCreate)
            Wrap(children: [
              if (widget.canCreate && c.choiceError != 403)
                TextButton(
                    onPressed: c.loading || c.operation.busy
                        ? null
                        : () => c.newOperation(),
                    child: Text(text(MaintenanceCopy.newMaintenance))),
              if (widget.canCreateFree)
                TextButton(
                    onPressed: c.loading || c.operation.busy
                        ? null
                        : () => c.newOperation(free: true),
                    child: Text(text(MaintenanceCopy.newFreeOperation))),
              if (widget.canCreateFree && widget.canAddImages && media != null)
                TextButton(
                  onPressed: c.loading || c.operation.busy
                      ? null
                      : () => c.newOperation(free: true, photo: true),
                  child: Text(text(MaintenanceCopy.photoOnlyOperation)),
                ),
            ]),
          if (c.choiceError != null)
            Text(
                '${text(MaintenanceCopy.loadChoicesFailed)}: ${c.choiceError}'),
          if (widget.canCreate && widget.writable && !c.denied && c.moreChoices)
            TextButton(
                onPressed: c.loadingChoices ? null : c.loadChoices,
                child: Text(text(MaintenanceCopy.moreChoices))),
          if (!c.denied &&
              c.photoCreate &&
              media != null &&
              widget.canAddImages &&
              widget.writable)
            PhotoOnlyOperation(
              key: ObjectKey(c.operation),
              createController: () => media(null),
              onCreated: c.openCreatedPhoto,
              onCancel: c.cancelPhoto,
            ),
          if (!c.denied && c.showFree && !c.photoCreate)
            FreeOperationWidget(
              key: ObjectKey(c.operation.detail ?? c.operation),
              controller: c.operation,
              canCreate: widget.canCreateFree && widget.writable,
              canUpdate: widget.canUpdateOperation && widget.writable,
              allowEmptyNote: operation != null &&
                  (_operationWithImages == operation.id ||
                      operation.note == null),
            ),
          if (!c.denied && !c.showFree)
            MaintenanceOperationWidget(
              key: ValueKey((
                MaintenanceOperationWidget,
                c.operation,
                c.operation.selectedOperationId
              )),
              controller: c.operation,
              publishedChoices: c.choices
                  .map((choice) => PublishedMaintenanceChoice(
                      choice.id, choice.tr, choice.en, choice.es,
                      suggestAtKm: choice.suggestAtKm))
                  .toList(),
              canCreate:
                  widget.canCreate && !c.loading && c.choiceError == null,
              canUpdateOperation: widget.canUpdateOperation && !c.denied,
              canUpdateChecklist: widget.canUpdateChecklist && !c.denied,
              visitOpen: widget.writable,
              mileageKm: widget.mileage,
            ),
          if (!c.denied && operation != null)
            OperationParts(
              key: ValueKey((OperationParts, c.operation, operation.id)),
              createController: () => c.parts(operation.id),
              canEdit: widget.writable && widget.canUpdateOperation,
              canVoid: widget.writable && widget.canVoidWork,
            ),
          if (!c.denied &&
              operation != null &&
              widget.writable &&
              widget.canVoidWork)
            TextButton(
              onPressed: c.operation.busy || c.operation.reloadRequired
                  ? null
                  : () async {
                      final selected = c.operation;
                      final confirmed = await showDialog<bool>(
                        context: context,
                        builder: (dialog) => AlertDialog(
                          title: Text(text(MaintenanceCopy.voidOperation)),
                          actions: [
                            TextButton(
                              onPressed: () => Navigator.pop(dialog, false),
                              child: Text(text(MaintenanceCopy.cancel)),
                            ),
                            FilledButton(
                              onPressed: () => Navigator.pop(dialog, true),
                              child: Text(text(MaintenanceCopy.voidOperation)),
                            ),
                          ],
                        ),
                      );
                      if (confirmed == true &&
                          mounted &&
                          identical(selected, c.operation)) {
                        await selected.voidSelected(operation);
                      }
                    },
              child: Text(text(MaintenanceCopy.voidOperation)),
            ),
          if (!c.denied && operation != null && media != null)
            OperationImages(
              key: ValueKey((OperationImages, c.operation, operation.id)),
              createController: () => media(operation.id),
              canAdd: widget.writable && widget.canAddImages,
              canVoid: widget.writable && widget.canVoidImages,
              onImages: (hasImages) {
                final id = hasImages ? operation.id : null;
                if (_operationWithImages != id) {
                  setState(() => _operationWithImages = id);
                }
              },
            ),
        ]);
      },
    );
  }
}

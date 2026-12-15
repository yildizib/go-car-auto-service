import 'package:material_ui/material_ui.dart';
import '../ui_service/maintenance_panel_controller.dart';
import 'free_operation_widget.dart';
import 'maintenance_operation_widget.dart';
import 'maintenance_copy.dart';

class MaintenancePanel extends StatefulWidget {
  const MaintenancePanel({
    super.key,
    required this.createController,
    required this.mileage,
    required this.canCreate,
    this.canCreateFree = false,
    required this.canUpdateOperation,
    required this.canUpdateChecklist,
    required this.writable,
  });
  final MaintenancePanelController Function() createController;
  final int? mileage;
  final bool canCreate, canCreateFree, canUpdateOperation, canUpdateChecklist;
  final bool writable;

  @override
  State<MaintenancePanel> createState() => _MaintenancePanelState();
}

class _MaintenancePanelState extends State<MaintenancePanel> {
  late final MaintenancePanelController controller;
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
              onTap: c.loading || c.operation.busy || c.freeCreateNeedsRefresh
                  ? null
                  : () => c.selectOperation(operation),
            ),
          if (c.freeCreateNeedsRefresh && !c.denied)
            TextButton(
              onPressed: c.loading ? null : c.refreshAfterFreeCreate,
              child: Text(text(MaintenanceCopy.checkOperationList)),
            ),
          if (widget.writable && !c.denied && !c.freeCreateNeedsRefresh)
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
            ]),
          if (c.choiceError != null)
            Text(
                '${text(MaintenanceCopy.loadChoicesFailed)}: ${c.choiceError}'),
          if (widget.canCreate && widget.writable && !c.denied && c.moreChoices)
            TextButton(
                onPressed: c.loadingChoices ? null : c.loadChoices,
                child: Text(text(MaintenanceCopy.moreChoices))),
          if (!c.denied && c.showFree)
            FreeOperationWidget(
              key: ObjectKey(c.operation.detail ?? c.operation),
              controller: c.operation,
              canCreate: widget.canCreateFree && widget.writable,
              canUpdate: widget.canUpdateOperation && widget.writable,
            ),
          if (!c.denied && !c.showFree)
            MaintenanceOperationWidget(
              key: ValueKey((c.operation, c.operation.selectedOperationId)),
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
        ]);
      },
    );
  }
}

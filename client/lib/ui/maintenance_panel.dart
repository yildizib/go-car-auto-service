import 'package:material_ui/material_ui.dart';
import '../ui_service/maintenance_panel_controller.dart';
import 'maintenance_operation_widget.dart';
import 'maintenance_copy.dart';

class MaintenancePanel extends StatefulWidget {
  const MaintenancePanel({
    super.key,
    required this.createController,
    required this.mileage,
    required this.canCreate,
    required this.canUpdateOperation,
    required this.canUpdateChecklist,
    required this.writable,
  });
  final MaintenancePanelController Function() createController;
  final int? mileage;
  final bool canCreate, canUpdateOperation, canUpdateChecklist, writable;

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
          if (c.loading) const LinearProgressIndicator(),
          if (c.error != null)
            Text('${text(MaintenanceCopy.loadOperationsFailed)}: ${c.error}'),
          for (final operation in c.operations)
            ListTile(
              title:
                  Text('${text(MaintenanceCopy.maintenance)} #${operation.id}'),
              subtitle: Text(operation.note ?? ''),
              onTap: c.operation.busy
                  ? null
                  : () => c.operation.load(operation.id),
            ),
          if (widget.canCreate &&
              widget.writable &&
              !c.denied &&
              c.choiceError != 403)
            TextButton(
                onPressed: c.operation.busy ? null : c.newOperation,
                child: Text(text(MaintenanceCopy.newMaintenance))),
          if (c.choiceError != null)
            Text(
                '${text(MaintenanceCopy.loadChoicesFailed)}: ${c.choiceError}'),
          if (widget.canCreate && widget.writable && !c.denied && c.moreChoices)
            TextButton(
                onPressed: c.loadingChoices ? null : c.loadChoices,
                child: Text(text(MaintenanceCopy.moreChoices))),
          MaintenanceOperationWidget(
            key: ObjectKey(c.operation),
            controller: c.operation,
            publishedChoices: c.choices
                .map((choice) => PublishedMaintenanceChoice(
                    choice.id, choice.tr, choice.en, choice.es,
                    suggestAtKm: choice.suggestAtKm))
                .toList(),
            canCreate: widget.canCreate && !c.denied && c.choiceError == null,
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

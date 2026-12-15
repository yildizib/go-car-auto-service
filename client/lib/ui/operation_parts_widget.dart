import 'package:material_ui/material_ui.dart';

import '../ui_service/operation_parts_controller.dart';
import 'maintenance_copy.dart';

class OperationParts extends StatefulWidget {
  const OperationParts({
    super.key,
    required this.createController,
    required this.canEdit,
    required this.canVoid,
  });

  final OperationPartsController Function() createController;
  final bool canEdit, canVoid;

  @override
  State<OperationParts> createState() => _OperationPartsState();
}

class _OperationPartsState extends State<OperationParts> {
  late final controller = widget.createController();
  String copy(MaintenanceCopy key) => maintenanceCopy(context, key);

  @override
  void initState() {
    super.initState();
    controller.load();
  }

  @override
  void dispose() {
    controller.dispose();
    super.dispose();
  }

  Future<void> edit([OperationPart? selected]) async {
    final input = await showDialog<OperationPartInput>(
      context: context,
      builder: (_) => _PartDialog(selected: selected),
    );
    if (mounted && widget.canEdit && input != null) {
      await controller.save(input, existing: selected);
    }
  }

  Future<void> remove(OperationPart selected) async {
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (context) => AlertDialog(
        title: Text(copy(MaintenanceCopy.removePart)),
        content: Text(selected.value.name),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(context, false),
            child: Text(copy(MaintenanceCopy.cancel)),
          ),
          FilledButton(
            onPressed: () => Navigator.pop(context, true),
            child: Text(copy(MaintenanceCopy.removePart)),
          ),
        ],
      ),
    );
    if (mounted && widget.canVoid && confirmed == true) {
      await controller.save(null, existing: selected);
    }
  }

  @override
  Widget build(BuildContext context) => ListenableBuilder(
        listenable: controller,
        builder: (context, _) {
          final disabled = controller.busy || controller.needsReload;
          if (controller.denied) return Text(copy(MaintenanceCopy.partError));
          return Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(copy(MaintenanceCopy.parts)),
              if (controller.busy) const LinearProgressIndicator(),
              if (controller.error != null)
                Text(copy(controller.needsReload
                    ? MaintenanceCopy.verifyFreeSave
                    : MaintenanceCopy.partError)),
              if (controller.error != null)
                TextButton(
                  onPressed: controller.busy ? null : controller.load,
                  child: Text(copy(MaintenanceCopy.reload)),
                ),
              for (final entry in controller.items)
                ListTile(
                  title: Text('${entry.value.name} × ${entry.value.quantity}'),
                  subtitle:
                      entry.value.code == null ? null : Text(entry.value.code!),
                  trailing: Wrap(
                    children: [
                      if (widget.canEdit)
                        IconButton(
                          tooltip: copy(MaintenanceCopy.editPart),
                          onPressed: disabled ? null : () => edit(entry),
                          icon: const Icon(Icons.edit),
                        ),
                      if (widget.canVoid)
                        IconButton(
                          tooltip: copy(MaintenanceCopy.removePart),
                          onPressed: disabled ? null : () => remove(entry),
                          icon: const Icon(Icons.delete_outline),
                        ),
                    ],
                  ),
                ),
              Wrap(children: [
                if (widget.canEdit)
                  TextButton(
                    onPressed: disabled ? null : edit,
                    child: Text(copy(MaintenanceCopy.addPart)),
                  ),
                if (controller.offset > 0)
                  TextButton(
                    onPressed: disabled
                        ? null
                        : () => controller.load(controller.offset - 25),
                    child: Text(copy(MaintenanceCopy.previousParts)),
                  ),
                if (controller.canNext)
                  TextButton(
                    onPressed: disabled
                        ? null
                        : () => controller.load(controller.offset + 25),
                    child: Text(copy(MaintenanceCopy.nextParts)),
                  ),
              ]),
            ],
          );
        },
      );
}

class _PartDialog extends StatefulWidget {
  const _PartDialog({this.selected});
  final OperationPart? selected;

  @override
  State<_PartDialog> createState() => _PartDialogState();
}

class _PartDialogState extends State<_PartDialog> {
  late final name = TextEditingController(text: widget.selected?.value.name);
  late final quantity =
      TextEditingController(text: widget.selected?.value.quantity);
  late final code = TextEditingController(text: widget.selected?.value.code);
  bool invalid = false;

  @override
  void dispose() {
    name.dispose();
    quantity.dispose();
    code.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    String copy(MaintenanceCopy key) => maintenanceCopy(context, key);
    return AlertDialog(
      scrollable: true,
      title: Text(copy(widget.selected == null
          ? MaintenanceCopy.addPart
          : MaintenanceCopy.editPart)),
      content: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          TextField(
              controller: name,
              decoration:
                  InputDecoration(labelText: copy(MaintenanceCopy.partName))),
          TextField(
            controller: quantity,
            keyboardType: const TextInputType.numberWithOptions(decimal: true),
            decoration:
                InputDecoration(labelText: copy(MaintenanceCopy.partQuantity)),
          ),
          TextField(
              controller: code,
              decoration:
                  InputDecoration(labelText: copy(MaintenanceCopy.partCode))),
          if (invalid) Text(copy(MaintenanceCopy.invalidPart)),
        ],
      ),
      actions: [
        TextButton(
          onPressed: () => Navigator.pop(context),
          child: Text(copy(MaintenanceCopy.cancel)),
        ),
        FilledButton(
          onPressed: () {
            final input = OperationPartInput.parse(
                name.text, code.text, quantity.text.replaceAll(',', '.'));
            if (input == null) {
              setState(() => invalid = true);
            } else {
              Navigator.pop(context, input);
            }
          },
          child: Text(copy(MaintenanceCopy.save)),
        ),
      ],
    );
  }
}

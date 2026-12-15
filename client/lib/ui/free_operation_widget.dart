import 'package:material_ui/material_ui.dart';

import '../ui_service/maintenance_operation_controller.dart';
import 'maintenance_copy.dart';

class FreeOperationWidget extends StatefulWidget {
  const FreeOperationWidget({
    super.key,
    required this.controller,
    required this.canCreate,
    required this.canUpdate,
    this.allowEmptyNote = false,
  });

  final MaintenanceOperationController controller;
  final bool canCreate, canUpdate;
  final bool allowEmptyNote;

  @override
  State<FreeOperationWidget> createState() => _FreeOperationWidgetState();
}

class _FreeOperationWidgetState extends State<FreeOperationWidget> {
  final _form = GlobalKey<FormState>();
  late final _title =
      TextEditingController(text: widget.controller.detail?.operation.title);
  late final _note =
      TextEditingController(text: widget.controller.detail?.operation.note);
  bool _editing = false;
  FreeOperationContent? _review;

  @override
  void dispose() {
    _title.dispose();
    _note.dispose();
    super.dispose();
  }

  void _prepareReview() {
    if (!_form.currentState!.validate()) return;
    setState(() {
      _review = FreeOperationContent.validate(_title.text, _note.text,
          allowEmptyNote: widget.allowEmptyNote);
    });
  }

  Widget _content(String? title, String? note) {
    return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      Text(title ?? '', style: Theme.of(context).textTheme.titleMedium),
      Text(note ?? ''),
    ]);
  }

  Widget _contribution(MaintenanceCopy label, String actor, DateTime time) {
    final localization = MaterialLocalizations.of(context);
    final local = time.toLocal();
    final date = localization.formatMediumDate(local);
    final clock = localization.formatTimeOfDay(TimeOfDay.fromDateTime(local),
        alwaysUse24HourFormat: MediaQuery.alwaysUse24HourFormatOf(context));
    return Text('${maintenanceCopy(context, label)} #$actor · $date $clock');
  }

  Widget _fields(bool enabled) {
    final title = TextFormField(
      controller: _title,
      enabled: enabled,
      textInputAction: TextInputAction.next,
      decoration: InputDecoration(
          labelText: maintenanceCopy(context, MaintenanceCopy.title)),
      validator: (value) => FreeOperationContent.isValid(
              value ?? '', FreeOperationContent.titleLimit)
          ? null
          : maintenanceCopy(context, MaintenanceCopy.invalidTitle),
    );
    final note = TextFormField(
      controller: _note,
      enabled: enabled,
      minLines: 3,
      maxLines: 6,
      decoration: InputDecoration(
          labelText: maintenanceCopy(context, MaintenanceCopy.note)),
      validator: (value) =>
          (widget.allowEmptyNote && (value ?? '').trim().isEmpty) ||
                  FreeOperationContent.isValid(
                      value ?? '', FreeOperationContent.noteLimit)
              ? null
              : maintenanceCopy(context, MaintenanceCopy.invalidNote),
    );
    return Form(
      key: _form,
      child: LayoutBuilder(
        builder: (context, constraints) => constraints.maxWidth >= 600
            ? Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Expanded(child: title),
                const SizedBox(width: 16),
                Expanded(flex: 2, child: note),
              ])
            : Column(children: [title, const SizedBox(height: 12), note]),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    String text(MaintenanceCopy copy) => maintenanceCopy(context, copy);
    final controller = widget.controller;
    final operation = controller.detail?.operation;
    final creating = controller.selectedOperationId == null;
    final canWrite = creating ? widget.canCreate : widget.canUpdate;
    final enabled = !controller.busy && !controller.reloadRequired;
    final showForm = canWrite && (creating || (operation != null && _editing));
    final review = _review;
    final error = controller.error;
    return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      Text(text(MaintenanceCopy.freeOperation)),
      if (controller.stale)
        Text(text(controller.reloadRequired
            ? MaintenanceCopy.reloadFailed
            : MaintenanceCopy.reloaded)),
      if (controller.reloadRequired && !controller.stale)
        Text(text(MaintenanceCopy.verifyFreeSave)),
      if (error != null)
        Text(error == 0
            ? text(MaintenanceCopy.saveFailed)
            : '${text(MaintenanceCopy.saveFailed)}: $error'),
      if (!creating && (controller.reloadRequired || operation == null))
        TextButton(
          onPressed: controller.busy ? null : controller.reload,
          child: Text(text(MaintenanceCopy.reload)),
        ),
      if (operation != null && !showForm) ...[
        _content(operation.title, operation.note),
        if (canWrite)
          TextButton(
            onPressed: enabled ? () => setState(() => _editing = true) : null,
            child: Text(text(MaintenanceCopy.edit)),
          ),
      ],
      if (showForm && review == null) ...[
        _fields(enabled),
        Wrap(children: [
          FilledButton(
            onPressed: enabled ? _prepareReview : null,
            child: Text(text(MaintenanceCopy.review)),
          ),
          if (!creating)
            TextButton(
              onPressed: enabled
                  ? () => setState(() {
                        _editing = false;
                        _title.text = operation!.title ?? '';
                        _note.text = operation.note ?? '';
                      })
                  : null,
              child: Text(text(MaintenanceCopy.cancel)),
            ),
        ]),
      ],
      if (showForm && review != null) ...[
        Text(text(MaintenanceCopy.review)),
        _content(review.title, review.note),
        Wrap(children: [
          FilledButton(
            onPressed: enabled
                ? () => creating
                    ? controller.createFree(review)
                    : controller.saveFree(review)
                : null,
            child: Text(text(MaintenanceCopy.save)),
          ),
          TextButton(
            onPressed:
                controller.busy ? null : () => setState(() => _review = null),
            child: Text(text(MaintenanceCopy.backToEdit)),
          ),
        ]),
      ],
      if (operation != null) ...[
        _contribution(MaintenanceCopy.createdBy, operation.createdBy,
            operation.createdAt),
        if (operation.updatedBy != null && operation.updatedAt != null)
          _contribution(MaintenanceCopy.updatedBy, operation.updatedBy!,
              operation.updatedAt!),
      ],
    ]);
  }
}

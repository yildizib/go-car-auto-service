import 'package:material_ui/material_ui.dart';
import '../ui_service/visit_controller.dart';
import 'visit_copy.dart';

const _fields = <(VisitCopy, int, bool)>[
  (VisitCopy.transferReason, 5000, true),
  (VisitCopy.result, 5000, true),
  (VisitCopy.pickupName, 200, true),
  (VisitCopy.pendingReason, 5000, false),
  (VisitCopy.complaint, 5000, true),
  (VisitCopy.odometer, 10, false),
  (VisitCopy.reason, 5000, false),
  (VisitCopy.dropOffName, 500, true),
  (VisitCopy.dropOffPhone, 500, true),
];

class VisitTransferForm extends StatefulWidget {
  const VisitTransferForm({
    super.key,
    required this.controller,
    required this.visit,
    required this.onSubmit,
    required this.onBack,
  });

  final VisitController controller;
  final Visit visit;
  final Future<bool> Function(String, Map<String, Object?>) onSubmit;
  final VoidCallback onBack;

  @override
  State<VisitTransferForm> createState() => _VisitTransferFormState();
}

class _VisitTransferFormState extends State<VisitTransferForm> {
  final _inputs = {
    for (final (copy, _, _) in _fields) copy: TextEditingController(),
  };
  String? _destination;
  Map<String, Object?>? _review;

  @override
  void dispose() {
    for (final input in _inputs.values) {
      input.dispose();
    }
    super.dispose();
  }

  void _prepareReview() {
    final values =
        _inputs.map((key, input) => MapEntry(key, input.text.trim()));
    final odometer = values[VisitCopy.odometer]!;
    final odometerReason = values[VisitCopy.reason]!;
    final km =
        RegExp(r'^[0-9]+$').hasMatch(odometer) ? int.tryParse(odometer) : null;
    final validOdometer = odometer.isEmpty
        ? odometerReason.isNotEmpty
        : km != null && km <= 2147483647 && odometerReason.isEmpty;

    if (_destination == null ||
        _fields.any((field) {
          final (copy, limit, required) = field;
          final value = values[copy]!;
          return (required && value.isEmpty) ||
              value.runes.length > limit ||
              value.contains('\u0000');
        })) {
      _showError(VisitCopy.transferRequired);
      return;
    }
    if (!validOdometer) {
      _showError(VisitCopy.required);
      return;
    }

    FocusScope.of(context).unfocus();
    setState(() => _review = {
          'reason': values[VisitCopy.transferReason],
          'resultSummary': values[VisitCopy.result],
          'pickupName': values[VisitCopy.pickupName],
          if (values[VisitCopy.pendingReason]!.isNotEmpty)
            'pendingItemsReason': values[VisitCopy.pendingReason],
          'intake': {
            'complaint': values[VisitCopy.complaint],
            if (km != null)
              'odometerKm': km
            else
              'odometerUnavailableReason': odometerReason,
            'dropOffName': values[VisitCopy.dropOffName],
            'dropOffPhone': values[VisitCopy.dropOffPhone],
          },
        });
  }

  void _showError(VisitCopy copy) => ScaffoldMessenger.of(context)
      .showSnackBar(SnackBar(content: Text(visitCopy(context, copy))));

  Future<void> _submit() async {
    final ok = await widget.onSubmit(_destination!, _review!);
    if (!ok && mounted) setState(() => _review = null);
  }

  @override
  Widget build(BuildContext context) {
    String label(VisitCopy copy) => visitCopy(context, copy);
    final controller = widget.controller;
    final visit = widget.visit;
    final busy = controller.busy;
    final reviewing = _review != null;
    return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      Text(label(VisitCopy.transferVisit),
          style: Theme.of(context).textTheme.headlineSmall),
      Text('${visit.customerName} · ${visit.plate}'),
      Text('${label(VisitCopy.sourceLocation)}: '
          '${controller.locationLabel(visit.locationId)}'),
      Text(label(VisitCopy.transferExplanation)),
      if (reviewing)
        Text('${label(VisitCopy.destinationLocation)}: '
            '${controller.locationLabel(_destination!)}')
      else
        DropdownButtonFormField<String>(
          initialValue: _destination,
          isExpanded: true,
          decoration:
              InputDecoration(labelText: label(VisitCopy.destinationLocation)),
          items: [
            for (final option in controller.locations)
              if (option.id != visit.locationId)
                DropdownMenuItem(value: option.id, child: Text(option.name)),
          ],
          onChanged:
              busy ? null : (value) => setState(() => _destination = value),
        ),
      for (final (copy, _, _) in _fields)
        if (reviewing)
          if (_inputs[copy]!.text.trim().isNotEmpty)
            Text('${label(copy)}: ${_inputs[copy]!.text.trim()}')
          else
            const SizedBox.shrink()
        else ...[
          if (copy == VisitCopy.pendingReason)
            Text(label(VisitCopy.pendingWarning)),
          TextField(
            controller: _inputs[copy],
            enabled: !busy,
            keyboardType: switch (copy) {
              VisitCopy.odometer => TextInputType.number,
              VisitCopy.dropOffPhone => TextInputType.phone,
              _ => TextInputType.text,
            },
            decoration: InputDecoration(labelText: label(copy)),
          ),
        ],
      FilledButton(
        onPressed: busy
            ? null
            : reviewing
                ? _submit
                : _prepareReview,
        child: Text(label(
            reviewing ? VisitCopy.confirmTransfer : VisitCopy.reviewLifecycle)),
      ),
      TextButton(
        onPressed: busy
            ? null
            : reviewing
                ? () => setState(() => _review = null)
                : widget.onBack,
        child: Text(label(VisitCopy.back)),
      ),
    ]);
  }
}

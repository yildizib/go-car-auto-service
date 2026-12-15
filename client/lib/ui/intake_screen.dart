import 'package:material_ui/material_ui.dart';

import '../ui_service/intake_controller.dart';
import '../ui_service/tenant_administration_controller.dart';
import '../ui_service/customer_controller.dart';
import '../ui_service/vehicle_controller.dart';
import 'customer_screen.dart';
import 'vehicle_screen.dart';
import 'shell.dart';
import 'intake_copy.dart';
import 'visit_copy.dart';
import 'visit_media_widget.dart';

class IntakeScreen extends StatefulWidget {
  const IntakeScreen({
    super.key,
    required this.controller,
    this.administration,
    this.appointmentId,
    this.customers,
    this.vehicles,
    this.showVisits = false,
  });
  final IntakeController controller;
  final TenantAdministrationController? administration;
  final String? appointmentId;
  final CustomerController? customers;
  final VehicleController? vehicles;
  final bool showVisits;
  @override
  State<IntakeScreen> createState() => _IntakeScreenState();
}

class _IntakeScreenState extends State<IntakeScreen> {
  final customerQuery = TextEditingController(),
      vehicleQuery = TextEditingController();
  final complaint = TextEditingController(),
      odometer = TextEditingController(),
      unavailable = TextEditingController();
  final name = TextEditingController(),
      phone = TextEditingController(),
      nationalId = TextEditingController(),
      email = TextEditingController();
  late int revision;
  bool review = false;
  bool get allowed =>
      widget.administration == null ||
      (widget.administration!.allows('visit.create') &&
          widget.administration!.allows('customer.read') &&
          widget.administration!.allows('vehicle.read') &&
          (widget.appointmentId == null ||
              widget.administration!.allows('appointment.read')));
  bool get conversionAllowed =>
      widget.administration?.allows('appointment.update') ?? true;
  bool get mediaRead => widget.administration?.allows('visit.read') ?? false;
  bool get mediaWrite =>
      mediaRead && (widget.administration?.allows('media.add') ?? false);
  List<TextEditingController> get fields => [
        customerQuery,
        vehicleQuery,
        complaint,
        odometer,
        unavailable,
        name,
        phone,
        nationalId,
        email,
      ];
  @override
  void initState() {
    super.initState();
    widget.controller.reset();
    revision = widget.controller.revision;
    widget.controller.addListener(changed);
    widget.administration?.addListener(accessChanged);
    accessChanged();
    if (widget.appointmentId != null) loadPreview();
  }

  void accessChanged() {
    final controller = widget.controller;
    controller.media?.setAccess(read: mediaRead, write: mediaWrite);
    controller.setCaptureAccess(
        confirm: allowed && mediaRead, photograph: mediaWrite);
  }

  IntakeCopy _captureLabel(IntakeCaptureField field) => switch (field) {
        IntakeCaptureField.plate => IntakeCopy.capturePlate,
        IntakeCaptureField.vin => IntakeCopy.captureVin,
        IntakeCaptureField.odometer => IntakeCopy.captureOdometer,
      };

  Future<void> _capture(IntakeCaptureField field) async {
    final controller = widget.controller;
    final originalRevision = revision;
    final photo = await controller.photograph(field);
    if (!mounted || originalRevision != revision || !controller.canPhotograph) {
      return;
    }
    if (photo == null) {
      if (controller.error != null) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
              content: Text(intakeCopy(context, IntakeCopy.cameraFallback))),
        );
      }
      return;
    }
    final form = GlobalKey<FormState>();
    var value = photo.candidate ?? '';
    final confirmed = await showDialog<String>(
      context: context,
      builder: (dialog) => AlertDialog(
        title: Text(intakeCopy(dialog, _captureLabel(field))),
        content: SingleChildScrollView(
          child: Form(
            key: form,
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                Image.memory(photo.bytes, height: 180, fit: BoxFit.contain),
                if (photo.candidate == null)
                  Text(intakeCopy(dialog, IntakeCopy.cameraFallback)),
                TextFormField(
                  initialValue: value,
                  decoration: InputDecoration(
                    labelText: intakeCopy(dialog, IntakeCopy.captureValue),
                  ),
                  keyboardType: field == IntakeCaptureField.odometer
                      ? TextInputType.number
                      : TextInputType.text,
                  onChanged: (text) => value = text,
                  validator: (input) {
                    final text = input?.trim() ?? '';
                    if (field == IntakeCaptureField.odometer) {
                      final number = int.tryParse(text);
                      if (!RegExp(r'^[0-9]+$').hasMatch(text) ||
                          number == null ||
                          number > 2147483647) {
                        return intakeCopy(dialog, IntakeCopy.invalid);
                      }
                    }
                    return text.isEmpty || text.length > 500
                        ? intakeCopy(dialog, IntakeCopy.invalid)
                        : null;
                  },
                ),
              ],
            ),
          ),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(dialog),
            child: Text(MaterialLocalizations.of(dialog).cancelButtonLabel),
          ),
          FilledButton(
            onPressed: () {
              if (form.currentState?.validate() != true) return;
              final text = value.trim();
              Navigator.pop(
                dialog,
                field == IntakeCaptureField.odometer
                    ? '${int.parse(text)}'
                    : text,
              );
            },
            child: Text(intakeCopy(dialog, IntakeCopy.useCapture)),
          ),
        ],
      ),
    );
    if (!mounted ||
        originalRevision != revision ||
        confirmed == null ||
        !controller.stageCapture(
            field, confirmed, photo.candidate, photo.bytes)) {
      return;
    }
    if (field == IntakeCaptureField.odometer) {
      odometer.text = confirmed;
      unavailable.clear();
    } else {
      vehicleQuery.text = confirmed;
      await controller.findVehicles(confirmed);
    }
  }

  Widget _captureControl(IntakeCaptureField field, bool blocked) {
    final controller = widget.controller;
    final staged = controller.capturedValue(field);
    if (staged != null) {
      return TextButton(
        onPressed: blocked ? null : () => controller.discardCapture(field),
        child:
            Text('${intakeCopy(context, IntakeCopy.discardCapture)}: $staged'),
      );
    }
    return TextButton(
      onPressed: blocked ? null : () => _capture(field),
      child: Text(intakeCopy(context, _captureLabel(field))),
    );
  }

  Future<void> loadPreview() async {
    final original = revision;
    if (await widget.controller.loadPreview(widget.appointmentId!) &&
        mounted &&
        revision == original) {
      final p = widget.controller.preview!;
      setState(() {
        complaint.text = p.complaint;
        name.text = p.contactName;
        phone.text = p.contactPhone;
        vehicleQuery.text = p.plateHint ?? '';
      });
    }
  }

  void changed() {
    if (revision == widget.controller.revision) return;
    revision = widget.controller.revision;
    for (final field in fields) {
      field.clear();
    }
    setState(() => review = false);
  }

  @override
  void dispose() {
    widget.controller.removeListener(changed);
    widget.administration?.removeListener(accessChanged);
    widget.controller.reset();
    for (final field in fields) {
      field.dispose();
    }
    super.dispose();
  }

  Future<void> toReview() async {
    final n = int.tryParse(odometer.text);
    if (widget.controller.customerId == null ||
        widget.controller.vehicleId == null ||
        complaint.text.trim().isEmpty ||
        name.text.trim().isEmpty ||
        phone.text.trim().isEmpty ||
        (odometer.text.isEmpty
            ? unavailable.text.trim().isEmpty
            : n == null ||
                n < 0 ||
                n > 2147483647 ||
                unavailable.text.trim().isNotEmpty)) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
            content: Semantics(
                liveRegion: true,
                child: Text(intakeCopy(context, IntakeCopy.requiredFields)))),
      );
      return;
    }
    final currentRevision = revision;
    if (await widget.controller.resolveForReview() &&
        mounted &&
        revision == currentRevision) {
      setState(() => review = true);
    }
  }

  Future<void> submit() async {
    final c = widget.controller;
    if (!allowed ||
        c.busy ||
        (c.preview != null && !c.direct && !conversionAllowed)) {
      return;
    }
    await widget.controller.create({
      'complaint': complaint.text.trim(),
      if (odometer.text.isNotEmpty)
        'odometerKm': int.parse(odometer.text)
      else
        'odometerUnavailableReason': unavailable.text.trim(),
      'dropOff': {
        'name': name.text.trim(),
        'phone': phone.text.trim(),
        if (nationalId.text.trim().isNotEmpty)
          'nationalId': nationalId.text.trim(),
        if (email.text.trim().isNotEmpty) 'email': email.text.trim(),
      },
    });
  }

  String selectionLabel(String label, String? id) {
    if (id == null) return intakeCopy(context, IntakeCopy.none);
    if (label == id) {
      return '${intakeCopy(context, IntakeCopy.identifier)}: $id';
    }
    return label;
  }

  @override
  Widget build(BuildContext context) => ListenableBuilder(
        listenable: Listenable.merge([
          widget.controller,
          if (widget.controller.media != null) widget.controller.media!,
          if (widget.administration != null) widget.administration!,
        ]),
        builder: (context, _) {
          final c = widget.controller, p = c.preview;
          final mediaBusy =
              (c.media?.picking ?? false) || (c.media?.uploading ?? false);
          final blocked = c.busy || c.mutating || c.uncertain || mediaBusy;
          return PopScope(
            canPop: !c.mutating && !c.confirmingCaptures && !mediaBusy,
            child: Scaffold(
              appBar: AppBar(
                title: Text(intakeCopy(context, IntakeCopy.title)),
                bottom: PreferredSize(
                  preferredSize: Size.fromHeight(
                      MediaQuery.textScalerOf(context).scale(20) * 2 + 8),
                  child: ActiveContextHeader(
                    tenant: c.tenantName,
                    location: c.locationName,
                  ),
                ),
              ),
              body: SingleChildScrollView(
                padding: const EdgeInsets.all(16),
                child: Center(
                  child: ConstrainedBox(
                    constraints: const BoxConstraints(maxWidth: 800),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        if (c.busy) const LinearProgressIndicator(),
                        if (c.error != null)
                          Semantics(
                              liveRegion: true,
                              child: Text(intakeCopy(
                                  context,
                                  switch (c.error!) {
                                    IntakeError.invalid => IntakeCopy.invalid,
                                    IntakeError.notFound => IntakeCopy.notFound,
                                    IntakeError.sessionExpired =>
                                      IntakeCopy.sessionExpired,
                                    IntakeError.forbidden =>
                                      IntakeCopy.forbidden,
                                    IntakeError.conflict => IntakeCopy.conflict,
                                    IntakeError.captureMismatch =>
                                      IntakeCopy.captureMismatch,
                                    IntakeError.unknownOutcome =>
                                      IntakeCopy.unknownOutcome,
                                    IntakeError.unavailable =>
                                      IntakeCopy.unavailable,
                                  }))),
                        if (!allowed)
                          Text(
                              intakeCopy(context, IntakeCopy.accessUnavailable))
                        else if (c.createdId != null) ...[
                          Text(
                              '${intakeCopy(context, IntakeCopy.visitOpened)}: ${c.createdId}'),
                          if (c.hasPendingCaptures) ...[
                            Text(
                                intakeCopy(context, IntakeCopy.capturePending)),
                            TextButton(
                              onPressed: c.busy || mediaBusy
                                  ? null
                                  : c.confirmCaptures,
                              child: Text(
                                  intakeCopy(context, IntakeCopy.retryCapture)),
                            ),
                          ],
                          if (widget.showVisits &&
                              (widget.administration?.allows('visit.read') ??
                                  true))
                            TextButton(
                              onPressed: c.busy || mediaBusy
                                  ? null
                                  : () => Navigator.pushNamed(
                                      context, '/visits',
                                      arguments: c.createdId),
                              child:
                                  Text(visitCopy(context, VisitCopy.openVisit)),
                            ),
                          if (c.media != null && mediaRead) ...[
                            IntakeMediaSelection(
                                controller: c.media!,
                                enabled: mediaWrite && !mediaBusy,
                                visitId: c.createdId),
                            VisitMediaGallery(
                                controller: c.media!, visitId: c.createdId!),
                          ],
                        ] else if (c.uncertain)
                          Text(intakeCopy(context, IntakeCopy.doNotRetry))
                        else if (widget.appointmentId != null && p == null) ...[
                          Text(intakeCopy(
                              context, IntakeCopy.previewUnavailable)),
                          TextButton(
                            onPressed: blocked ? null : loadPreview,
                            child: Text(intakeCopy(
                                context, IntakeCopy.reloadAppointment)),
                          ),
                        ] else if (p != null &&
                            !c.direct &&
                            (p.locationId != c.locationId ||
                                !p.canConvert)) ...[
                          Text(
                            p.locationId != c.locationId
                                ? intakeCopy(context, IntakeCopy.wrongLocation)
                                : intakeCopy(context, IntakeCopy.cannotConvert),
                          ),
                          TextButton(
                            onPressed: blocked ? null : c.useDirect,
                            child: Text(
                                intakeCopy(context, IntakeCopy.directContinue)),
                          ),
                        ] else if (p != null &&
                            !c.direct &&
                            !conversionAllowed) ...[
                          Text(intakeCopy(
                              context, IntakeCopy.conversionUnavailable)),
                        ] else if (review && c.resolution != null) ...[
                          Text(
                            p != null && !c.direct
                                ? intakeCopy(context, IntakeCopy.reviewArrival)
                                : intakeCopy(context, IntakeCopy.reviewDirect),
                          ),
                          Text(
                              '${intakeCopy(context, IntakeCopy.customer)}: ${c.resolution!.customerName} #${c.resolution!.customerId}'),
                          Text(
                              '${intakeCopy(context, IntakeCopy.vehicle)}: ${c.resolution!.plate} #${c.resolution!.vehicleId}'),
                          if (c.resolution!.vin == null)
                            Text(intakeCopy(context, IntakeCopy.vinAbsent)),
                          Text(
                              '${intakeCopy(context, IntakeCopy.complaint)}: ${complaint.text}'),
                          Text(
                            odometer.text.isEmpty
                                ? '${intakeCopy(context, IntakeCopy.odometerUnavailable)}: ${unavailable.text}'
                                : '${intakeCopy(context, IntakeCopy.odometer)}: ${odometer.text} km',
                          ),
                          Text(
                              '${intakeCopy(context, IntakeCopy.dropOff)}: ${name.text} · ${phone.text}'),
                          if (nationalId.text.isNotEmpty)
                            Text(intakeCopy(
                                context, IntakeCopy.nationalProvided)),
                          if (email.text.isNotEmpty)
                            Text(intakeCopy(context, IntakeCopy.emailProvided)),
                          if (c.media != null)
                            IntakeMediaSelection(
                                controller: c.media!,
                                enabled: !blocked && mediaWrite),
                          TextButton(
                            onPressed: blocked || !allowed ? null : submit,
                            child:
                                Text(intakeCopy(context, IntakeCopy.confirm)),
                          ),
                          TextButton(
                            onPressed: blocked
                                ? null
                                : () => setState(() => review = false),
                            child: Text(intakeCopy(context, IntakeCopy.back)),
                          ),
                        ] else ...[
                          Text(
                            p != null && !c.direct
                                ? intakeCopy(context, IntakeCopy.arrival)
                                : intakeCopy(context, IntakeCopy.walkIn),
                          ),
                          TextField(
                            controller: customerQuery,
                            decoration: InputDecoration(
                              labelText:
                                  intakeCopy(context, IntakeCopy.findCustomer),
                            ),
                          ),
                          TextButton(
                            onPressed: blocked
                                ? null
                                : () => c.findCustomers(customerQuery.text),
                            child: Text(intakeCopy(
                                context, IntakeCopy.searchCustomers)),
                          ),
                          for (final item in c.customers)
                            ListTile(
                              title: Text(item.name),
                              subtitle: Text(
                                [
                                  if (item.phone != null) item.phone!,
                                  '#${item.id}',
                                ].join(' · '),
                              ),
                              selected: c.customerId == item.id,
                              onTap: blocked
                                  ? null
                                  : () => c.chooseCustomer(item.id),
                            ),
                          Text(
                              '${intakeCopy(context, IntakeCopy.selectedCustomer)}: ${selectionLabel(c.selectedCustomerLabel, c.customerId)}'),
                          if (widget.customers != null &&
                              (widget.administration
                                      ?.allows('customer.create') ??
                                  true))
                            TextButton(
                              onPressed: blocked
                                  ? null
                                  : () => Navigator.push(
                                        context,
                                        MaterialPageRoute<void>(
                                          builder: (_) => CustomerScreen(
                                            controller: widget.customers!,
                                          ),
                                        ),
                                      ),
                              child: Text(intakeCopy(
                                  context, IntakeCopy.createCustomer)),
                            ),
                          TextField(
                            controller: vehicleQuery,
                            decoration: InputDecoration(
                              labelText:
                                  intakeCopy(context, IntakeCopy.findVehicle),
                            ),
                          ),
                          TextButton(
                            onPressed: blocked
                                ? null
                                : () => c.findVehicles(vehicleQuery.text),
                            child: Text(
                                intakeCopy(context, IntakeCopy.searchVehicles)),
                          ),
                          if (c.canPhotograph)
                            Wrap(children: [
                              _captureControl(
                                  IntakeCaptureField.plate, blocked),
                              _captureControl(IntakeCaptureField.vin, blocked),
                            ]),
                          for (final item in c.vehicles)
                            ListTile(
                              title: Text(item.plate),
                              subtitle: Text(
                                [
                                  if (item.make != null) item.make!,
                                  if (item.model != null) item.model!,
                                  if (item.vin != null) item.vin!,
                                  '#${item.id}',
                                ].join(' · '),
                              ),
                              selected: c.vehicleId == item.id,
                              onTap: blocked
                                  ? null
                                  : () => c.chooseVehicle(item.id),
                            ),
                          Text(
                              '${intakeCopy(context, IntakeCopy.selectedVehicle)}: ${selectionLabel(c.selectedVehicleLabel, c.vehicleId)}'),
                          if (widget.vehicles != null &&
                              (widget.administration
                                      ?.allows('vehicle.create') ??
                                  true))
                            TextButton(
                              onPressed: blocked
                                  ? null
                                  : () => Navigator.push(
                                        context,
                                        MaterialPageRoute<void>(
                                          builder: (_) => VehicleScreen(
                                              controller: widget.vehicles!),
                                        ),
                                      ),
                              child: Text(intakeCopy(
                                  context, IntakeCopy.createVehicle)),
                            ),
                          TextField(
                            controller: complaint,
                            decoration: InputDecoration(
                                labelText:
                                    intakeCopy(context, IntakeCopy.complaint)),
                          ),
                          TextField(
                            controller: odometer,
                            keyboardType: TextInputType.number,
                            decoration: InputDecoration(
                              labelText:
                                  intakeCopy(context, IntakeCopy.odometerKm),
                            ),
                          ),
                          if (c.canPhotograph)
                            _captureControl(
                                IntakeCaptureField.odometer, blocked),
                          TextField(
                            controller: unavailable,
                            decoration: InputDecoration(
                              labelText: intakeCopy(
                                  context, IntakeCopy.unavailableReason),
                            ),
                          ),
                          TextField(
                            controller: name,
                            decoration: InputDecoration(
                              labelText:
                                  intakeCopy(context, IntakeCopy.dropOffName),
                            ),
                          ),
                          TextField(
                            controller: phone,
                            decoration: InputDecoration(
                              labelText:
                                  intakeCopy(context, IntakeCopy.dropOffPhone),
                            ),
                          ),
                          TextField(
                            controller: nationalId,
                            decoration: InputDecoration(
                              labelText: intakeCopy(
                                  context, IntakeCopy.nationalOptional),
                            ),
                          ),
                          TextField(
                            controller: email,
                            decoration: InputDecoration(
                              labelText:
                                  intakeCopy(context, IntakeCopy.emailOptional),
                            ),
                          ),
                          if (c.media != null)
                            IntakeMediaSelection(
                                controller: c.media!,
                                enabled: !blocked && mediaWrite),
                          TextButton(
                            onPressed: blocked ? null : toReview,
                            child: Text(intakeCopy(context, IntakeCopy.review)),
                          ),
                        ],
                      ],
                    ),
                  ),
                ),
              ),
            ),
          );
        },
      );
}

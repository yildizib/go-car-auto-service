import 'package:material_ui/material_ui.dart';
import '../ui_service/tenant_administration_controller.dart';
import '../ui_service/visit_controller.dart';
import '../ui_service/visit_media_controller.dart';
import 'shell.dart';
import 'visit_copy.dart';
import 'visit_media_widget.dart';
import 'visit_timeline_widget.dart';
import 'visit_transfer_form.dart';
import 'audit_copy.dart';
import 'maintenance_panel.dart';
import 'amendment_form.dart';

class VisitScreen extends StatefulWidget {
  const VisitScreen(
      {super.key,
      required this.controller,
      this.media,
      this.administration,
      this.initialId,
      this.onChangeLocation,
      this.onSignOut});
  final VisitController controller;
  final VisitMediaController? media;
  final TenantAdministrationController? administration;
  final String? initialId;
  final VoidCallback? onChangeLocation, onSignOut;
  @override
  State<VisitScreen> createState() => _VisitScreenState();
}

class _VisitScreenState extends State<VisitScreen> {
  final start = TextEditingController(),
      end = TextEditingController(),
      locationId = TextEditingController();
  final complaint = TextEditingController(),
      odometer = TextEditingController(),
      reason = TextEditingController();
  final lifecycleSummary = TextEditingController(),
      pickupName = TextEditingController(),
      pendingReason = TextEditingController();
  final amendmentSummary = TextEditingController();
  VisitLifecycle? lifecycle;
  Visit? lifecycleVisit;
  Map<String, String>? reviewedLifecycle;
  String? location, status;
  String page = 'list';
  late int revision;
  late bool readAllowed;
  late bool pendingInitial;
  bool allows(String permission) =>
      widget.administration?.allows(permission) ?? true;
  String label(VisitCopy key) => visitCopy(context, key);
  String statusLabel(String value) => label(switch (value) {
        'open' => VisitCopy.open,
        'closed' => VisitCopy.closedStatus,
        _ => VisitCopy.canceled,
      });
  @override
  void initState() {
    super.initState();
    revision = widget.controller.revision;
    readAllowed = allows('visit.read');
    widget.media?.setAccess(read: readAllowed, write: false);
    pendingInitial = widget.initialId != null;
    widget.controller.addListener(changed);
    widget.administration?.addListener(accessChanged);
    if (!readAllowed) {
      return;
    } else if (widget.initialId == null) {
      widget.controller.search();
    } else {
      pendingInitial = false;
      open(widget.initialId!);
    }
  }

  void changed() {
    if (revision == widget.controller.revision) return;
    revision = widget.controller.revision;
    pendingInitial = false;
    clearLifecycle();
    amendmentSummary.clear();
    for (final field in [start, end, locationId, complaint, odometer, reason]) {
      field.clear();
    }
    if (mounted) {
      setState(() {
        page = 'list';
        location = status = null;
      });
    }
  }

  void accessChanged() {
    if (!mounted) return;
    final canRead = allows('visit.read');
    if (!allows('history.read')) widget.controller.timeline?.clear();
    widget.media?.setAccess(read: canRead, write: false);
    if (!canRead && readAllowed) {
      widget.controller.clearAccess();
    }
    if (canRead && !readAllowed) {
      if (!pendingInitial) {
        widget.controller.search();
      } else {
        pendingInitial = false;
        open(widget.initialId!);
      }
    }
    readAllowed = canRead;
    if (lifecycle case final action? when !canFinalize(action)) {
      clearLifecycle();
      if (page == 'lifecycle') page = 'detail';
    }
    if (page == 'transfer' && !canTransfer(widget.controller.selected)) {
      page = 'detail';
    }
    if (page == 'amend' && !canAmend(widget.controller.selected)) {
      amendmentSummary.clear();
      page = 'detail';
    }
    if (!allows('visit.read') || !allows('visit.update_open')) {
      complaint.clear();
      odometer.clear();
      reason.clear();
      if (page == 'edit') setState(() => page = 'detail');
    }
    setState(() {});
  }

  @override
  void dispose() {
    widget.controller.removeListener(changed);
    widget.administration?.removeListener(accessChanged);
    widget.controller.cancelPending();
    for (final field in [
      start,
      end,
      locationId,
      complaint,
      odometer,
      reason,
      lifecycleSummary,
      pickupName,
      pendingReason,
      amendmentSummary,
    ]) {
      field.dispose();
    }
    super.dispose();
  }

  Future<void> open(String id) async {
    if (await widget.controller.open(id) && mounted) {
      setState(() => page = 'detail');
    }
  }

  bool canFinalize(VisitLifecycle action) =>
      allows('visit.read') &&
      widget.administration?.allows('visit.${action.name}') == true;
  bool canAmend(Visit? visit) =>
      visit?.status == 'closed' &&
      visit?.locationId == widget.controller.activeLocationId &&
      allows('visit.read') &&
      widget.administration?.allows('visit.amend_closed') == true;

  Widget amendmentForm(Visit visit) => AmendmentForm(
        key: ValueKey(visit),
        title: amendmentCopy(context, 'Amend closed visit',
            'Kapalı kaydı düzelt', 'Corregir visita cerrada'),
        editor: TextField(
          controller: amendmentSummary,
          enabled: !widget.controller.busy,
          maxLines: 3,
          decoration: InputDecoration(labelText: label(VisitCopy.result)),
        ),
        labels: {'resultSummary': label(VisitCopy.result)},
        busy: widget.controller.busy,
        onPreview: () =>
            widget.controller.previewAmendment(visit, amendmentSummary.text),
        onSubmit: (preview, reason) async {
          if (!canAmend(visit)) return false;
          final ok = await widget.controller.amend(visit, preview, reason);
          if (mounted &&
              page == 'amend' &&
              (ok || !identical(widget.controller.selected, visit))) {
            setState(() => page = 'detail');
          }
          return ok;
        },
        onBack: () => setState(() => page = 'detail'),
      );

  bool canTransfer(Visit? visit) =>
      visit != null &&
      visit.status == 'open' &&
      visit.locationId == widget.controller.activeLocationId &&
      canFinalize(VisitLifecycle.close) &&
      widget.administration?.allows('visit.create') == true &&
      widget.controller.locations
          .any((location) => location.id != visit.locationId);

  Future<bool> submitTransfer(
      Visit visit, String destination, Map<String, Object?> fields) async {
    if (!canTransfer(visit)) return false;
    final ok = await widget.controller.transfer(visit, destination, fields);
    if (!mounted || page != 'transfer') return ok;
    if (ok || !identical(widget.controller.selected, visit)) {
      setState(() => page = 'detail');
    }
    if (ok) {
      ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text(label(VisitCopy.transferComplete))));
    }
    return ok;
  }

  void clearLifecycle() {
    lifecycle = null;
    lifecycleVisit = null;
    reviewedLifecycle = null;
    lifecycleSummary.clear();
    pickupName.clear();
    pendingReason.clear();
  }

  void startLifecycle(Visit visit, VisitLifecycle action) {
    if (!canFinalize(action)) return;
    setState(() {
      clearLifecycle();
      lifecycle = action;
      lifecycleVisit = visit;
      page = 'lifecycle';
    });
  }

  void reviewLifecycle(VisitLifecycle action) {
    final isClose = action == VisitLifecycle.close;
    final summary = lifecycleSummary.text.trim();
    final name = pickupName.text.trim();
    final pending = pendingReason.text.trim();
    bool valid(String value, int limit) =>
        value.isNotEmpty &&
        value.runes.length <= limit &&
        !value.contains('\u0000');
    if (!valid(summary, 5000) ||
        (isClose &&
            (!valid(name, 200) ||
                (pending.isNotEmpty && !valid(pending, 5000))))) {
      ScaffoldMessenger.of(context)
          .showSnackBar(SnackBar(content: Text(label(VisitCopy.required))));
      return;
    }
    FocusScope.of(context).unfocus();
    setState(() => reviewedLifecycle = isClose
        ? {
            'resultSummary': summary,
            'pickupName': name,
            if (pending.isNotEmpty) 'pendingItemsReason': pending,
          }
        : {'reason': summary});
  }

  Future<void> confirmLifecycle() async {
    final action = lifecycle;
    final visit = lifecycleVisit;
    final fields = reviewedLifecycle;
    if (action == null ||
        visit == null ||
        fields == null ||
        !canFinalize(action)) {
      return;
    }
    final ok = await widget.controller.finalize(visit, action, fields);
    if (!mounted || !identical(lifecycleVisit, visit)) return;
    if (ok || !identical(widget.controller.selected, visit)) {
      setState(() {
        clearLifecycle();
        page = 'detail';
      });
    } else {
      setState(() => reviewedLifecycle = null);
    }
    if (ok) {
      final message = action == VisitLifecycle.close
          ? VisitCopy.visitClosed
          : VisitCopy.visitCanceled;
      ScaffoldMessenger.of(context)
          .showSnackBar(SnackBar(content: Text(label(message))));
    }
  }

  void edit() {
    final value = widget.controller.selected;
    if (value == null ||
        !allows('visit.read') ||
        !allows('visit.update_open') ||
        value.status != 'open' ||
        value.locationId != widget.controller.activeLocationId) {
      return;
    }
    complaint.text = value.complaint ?? '';
    odometer.text = value.odometerKm?.toString() ?? '';
    reason.text = value.odometerUnavailableReason ?? '';
    setState(() => page = 'edit');
  }

  Future<void> save() async {
    final value = widget.controller.selected;
    if (value == null ||
        !allows('visit.read') ||
        !allows('visit.update_open')) {
      return;
    }
    final text = odometer.text.trim();
    final km = int.tryParse(text);
    if (complaint.text.trim().isEmpty ||
        complaint.text.length > 5000 ||
        (text.isEmpty
            ? reason.text.trim().isEmpty || reason.text.length > 5000
            : km == null ||
                km < 0 ||
                km > 2147483647 ||
                reason.text.trim().isNotEmpty)) {
      ScaffoldMessenger.of(context)
          .showSnackBar(SnackBar(content: Text(label(VisitCopy.required))));
      return;
    }
    final ok = await widget.controller
        .save(value, complaint.text, km, text.isEmpty ? reason.text : null);
    if (mounted && ok) setState(() => page = 'detail');
    if (mounted && !ok && widget.controller.reloadId != null) {
      setState(() => page = 'detail');
    }
  }

  void back() {
    if (widget.controller.mutating) return;
    widget.controller.cancelPending();
    setState(() => page = 'list');
    widget.controller.refreshList();
  }

  Widget list() =>
      Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Text(label(VisitCopy.filter)),
        DropdownButton<String>(
            value: location ?? '',
            items: [
              DropdownMenuItem(
                  value: '', child: Text(label(VisitCopy.allLocations))),
              for (final item in widget.controller.locations)
                DropdownMenuItem(value: item.id, child: Text(item.name)),
            ],
            onChanged: widget.controller.busy
                ? null
                : (value) =>
                    setState(() => location = value == '' ? null : value)),
        TextField(
            controller: locationId,
            keyboardType: TextInputType.number,
            decoration:
                InputDecoration(labelText: label(VisitCopy.locationId))),
        DropdownButton<String>(
            value: status ?? '',
            items: [
              DropdownMenuItem(
                  value: '', child: Text(label(VisitCopy.allStatuses))),
              for (final value in ['open', 'closed', 'canceled'])
                DropdownMenuItem(value: value, child: Text(statusLabel(value))),
            ],
            onChanged: widget.controller.busy
                ? null
                : (value) =>
                    setState(() => status = value == '' ? null : value)),
        TextField(
            controller: start,
            decoration: InputDecoration(labelText: label(VisitCopy.from))),
        TextField(
            controller: end,
            decoration: InputDecoration(labelText: label(VisitCopy.to))),
        TextButton(
            onPressed: widget.controller.busy
                ? null
                : () => widget.controller.search(
                    locationId: locationId.text.trim().isEmpty
                        ? location
                        : locationId.text.trim(),
                    status: status,
                    start: start.text.trim().isEmpty ? null : start.text.trim(),
                    end: end.text.trim().isEmpty ? null : end.text.trim()),
            child: Text(label(VisitCopy.apply))),
        if (!widget.controller.busy &&
            widget.controller.items.isEmpty &&
            widget.controller.error == null)
          Text(label(VisitCopy.empty)),
        for (final item in widget.controller.items)
          ListTile(
              title: Text('${item.customerName} · ${item.plate}'),
              subtitle: Text(
                  '${item.localCreatedAt} · ${statusLabel(item.status)} · ${label(VisitCopy.location)}: ${widget.controller.locationLabel(item.locationId)}'),
              onTap: widget.controller.busy ? null : () => open(item.id)),
        Wrap(children: [
          TextButton(
              onPressed: widget.controller.busy || widget.controller.offset == 0
                  ? null
                  : widget.controller.previousPage,
              child: Text(label(VisitCopy.previous))),
          TextButton(
              onPressed: widget.controller.busy || !widget.controller.canNext
                  ? null
                  : widget.controller.nextPage,
              child: Text(label(VisitCopy.next))),
        ]),
      ]);
  Widget detail() {
    final value = widget.controller.selected;
    final reload = widget.controller.reloadId;
    if (value == null) {
      return Column(children: [
        if (reload != null)
          TextButton(
              onPressed: widget.controller.busy ? null : () => open(reload),
              child: Text(label(VisitCopy.reload))),
        TextButton(
            onPressed: widget.controller.busy ? null : back,
            child: Text(label(VisitCopy.back))),
      ]);
    }
    Widget row(VisitCopy key, Object? text) =>
        text == null ? const SizedBox.shrink() : Text('${label(key)}: $text');
    return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      Text('${value.customerName} · ${value.plate}',
          style: Theme.of(context).textTheme.headlineSmall),
      row(
          VisitCopy.location,
          value.locationName == null
              ? widget.controller.locationLabel(value.locationId)
              : '${value.locationName} (#${value.locationId})'),
      row(VisitCopy.customer, '${value.customerName} (#${value.customerId})'),
      row(VisitCopy.vehicle, '${value.plate} (#${value.vehicleId})'),
      row(VisitCopy.status, statusLabel(value.status)),
      row(VisitCopy.created, value.localCreatedAt),
      row(
          VisitCopy.closed,
          value.closedAt == null
              ? null
              : DateTime.parse(value.closedAt!).toLocal()),
      row(
          VisitCopy.updated,
          value.updatedAt == null
              ? null
              : DateTime.parse(value.updatedAt!).toLocal()),
      row(VisitCopy.appointment, value.appointmentId),
      if (value.previousVisitId case final previousId?)
        TextButton(
          onPressed: widget.controller.busy ? null : () => open(previousId),
          child: Text('${label(VisitCopy.previousVisit)}: #$previousId'),
        ),
      for (final nextId in value.nextVisitIds)
        TextButton(
          onPressed: widget.controller.busy ? null : () => open(nextId),
          child: Text('${label(VisitCopy.nextVisit)}: #$nextId'),
        ),
      row(VisitCopy.complaint, value.complaint),
      row(VisitCopy.odometer, value.odometerKm),
      row(VisitCopy.reason, value.odometerUnavailableReason),
      row(VisitCopy.result, value.resultSummary),
      row(VisitCopy.pendingReason, value.pendingItemsReason),
      row(VisitCopy.cancellationReason, value.cancellationReason),
      row(VisitCopy.transferReason, value.transferReason),
      if (widget.controller.hasMaintenance &&
          widget.controller.activeTenantId != null &&
          widget.controller.activeLocationId != null &&
          widget.administration?.allows('visit.read') == true)
        MaintenancePanel(
          key: ValueKey(
              '${widget.controller.revision}:${value.id}:${value.locationId}:${value.status}:${widget.administration?.allows('operation.create')}:${widget.administration?.allows('checklist.apply')}:${widget.administration?.allows('operation.update_open')}:${widget.administration?.allows('checklist.update')}:${widget.administration?.allows('operation.void_open')}:${widget.administration?.allows('media.add')}:${widget.administration?.allows('media.void_open')}'),
          createController: () => widget.controller.createMaintenancePanel(
              value.id,
              widget.administration?.allows('operation.create') == true &&
                  widget.administration?.allows('checklist.apply') == true,
              canCreateFree:
                  widget.administration?.allows('operation.create') == true),
          mileage: value.odometerKm,
          writable: value.status == 'open' &&
              value.locationId == widget.controller.activeLocationId,
          canCreate:
              widget.administration?.allows('operation.create') == true &&
                  widget.administration?.allows('checklist.apply') == true,
          canCreateFree:
              widget.administration?.allows('operation.create') == true,
          canUpdateOperation:
              widget.administration?.allows('operation.update_open') == true,
          canVoidPart:
              widget.administration?.allows('operation.void_open') == true,
          canAddImages: widget.administration?.allows('media.add') == true,
          canVoidImages:
              widget.administration?.allows('media.void_open') == true,
          canUpdateChecklist:
              widget.administration?.allows('checklist.update') == true,
        ),
      Text(label(VisitCopy.handovers)),
      for (final handover in value.handovers ?? [])
        Text(
            '${label(handover.kind == 'dropoff' ? VisitCopy.dropoff : VisitCopy.pickup)}: ${handover.personName} ${handover.personPhone ?? ''} · ${DateTime.parse(handover.createdAt).toLocal()}'),
      if (!(widget.controller.hasMaintenance &&
          widget.controller.activeTenantId != null &&
          widget.controller.activeLocationId != null &&
          widget.administration?.allows('visit.read') == true))
        Text(label(VisitCopy.workPending)),
      if (widget.media != null && allows('visit.read'))
        VisitMediaGallery(controller: widget.media!, visitId: value.id)
      else
        Text(label(VisitCopy.mediaPending)),
      if (widget.controller.timeline != null &&
          allows('visit.read') &&
          allows('history.read'))
        VisitTimeline(
            controller: widget.controller.timeline!, visitId: value.id)
      else if (!allows('history.read'))
        Text(auditLabel(context, 'forbidden'))
      else
        Text(label(VisitCopy.timelinePending)),
      if (value.status == 'open' &&
          value.locationId == widget.controller.activeLocationId &&
          allows('visit.read') &&
          allows('visit.update_open'))
        TextButton(
            onPressed: widget.controller.busy ? null : edit,
            child: Text(label(VisitCopy.edit))),
      if (value.status == 'open' &&
          value.locationId == widget.controller.activeLocationId)
        for (final (action, copy) in [
          (VisitLifecycle.close, VisitCopy.closeWithPickup),
          (VisitLifecycle.cancel, VisitCopy.cancelVisit),
        ])
          if (canFinalize(action))
            TextButton(
                onPressed: widget.controller.busy
                    ? null
                    : () => startLifecycle(value, action),
                child: Text(label(copy))),
      if (canTransfer(value))
        TextButton(
          onPressed: widget.controller.busy
              ? null
              : () => setState(() => page = 'transfer'),
          child: Text(label(VisitCopy.transferVisit)),
        ),
      if (canAmend(value))
        TextButton(
          onPressed: widget.controller.busy
              ? null
              : () {
                  amendmentSummary.text = value.resultSummary ?? '';
                  setState(() => page = 'amend');
                },
          child: Text(amendmentCopy(context, 'Amend closed visit',
              'Kapalı kaydı düzelt', 'Corregir visita cerrada')),
        ),
      TextButton(
          onPressed: widget.controller.busy ? null : back,
          child: Text(label(VisitCopy.back))),
    ]);
  }

  Widget lifecycleForm() {
    final action = lifecycle;
    final visit = lifecycleVisit;
    if (action == null || visit == null || !canFinalize(action)) {
      return detail();
    }
    final isClose = action == VisitLifecycle.close;
    final review = reviewedLifecycle;
    final busy = widget.controller.busy;
    Widget field(TextEditingController controller, VisitCopy copy, String key) {
      final value = review?[key];
      if (review != null) {
        return value == null
            ? const SizedBox.shrink()
            : Text('${label(copy)}: $value');
      }
      return TextField(
        controller: controller,
        enabled: !busy,
        maxLines: key == 'pickupName' ? 1 : 3,
        decoration: InputDecoration(labelText: label(copy)),
      );
    }

    return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      Text(label(isClose ? VisitCopy.closeWithPickup : VisitCopy.cancelVisit),
          style: Theme.of(context).textTheme.headlineSmall),
      Text('${visit.customerName} · ${visit.plate}'),
      field(
          lifecycleSummary,
          isClose ? VisitCopy.result : VisitCopy.cancellationReason,
          isClose ? 'resultSummary' : 'reason'),
      if (isClose) ...[
        field(pickupName, VisitCopy.pickupName, 'pickupName'),
        Text(label(VisitCopy.pendingWarning)),
        field(pendingReason, VisitCopy.pendingReason, 'pendingItemsReason'),
      ],
      FilledButton(
          onPressed: busy
              ? null
              : review == null
                  ? () => reviewLifecycle(action)
                  : confirmLifecycle,
          child: Text(label(review == null
              ? VisitCopy.reviewLifecycle
              : isClose
                  ? VisitCopy.confirmClose
                  : VisitCopy.confirmCancel))),
      TextButton(
          onPressed: busy
              ? null
              : () => setState(() {
                    if (review != null) {
                      reviewedLifecycle = null;
                    } else {
                      clearLifecycle();
                      page = 'detail';
                    }
                  }),
          child: Text(label(VisitCopy.back))),
    ]);
  }

  Widget form() => Column(children: [
        TextField(
            controller: complaint,
            maxLength: 5000,
            decoration: InputDecoration(labelText: label(VisitCopy.complaint))),
        TextField(
            controller: odometer,
            keyboardType: TextInputType.number,
            decoration: InputDecoration(labelText: label(VisitCopy.odometer))),
        TextField(
            controller: reason,
            maxLength: 5000,
            decoration: InputDecoration(labelText: label(VisitCopy.reason))),
        TextButton(
            onPressed: widget.controller.busy ? null : save,
            child: Text(label(VisitCopy.save))),
        TextButton(
            onPressed: widget.controller.busy
                ? null
                : () => setState(() => page = 'detail'),
            child: Text(label(VisitCopy.back))),
      ]);
  @override
  Widget build(BuildContext context) => ListenableBuilder(
      listenable: Listenable.merge([
        widget.controller,
        if (widget.administration != null) widget.administration!
      ]),
      builder: (context, _) {
        final c = widget.controller;
        final error = switch (c.error) {
          VisitError.contextRequired ||
          VisitError.forbidden =>
            VisitCopy.forbidden,
          VisitError.sessionExpired => VisitCopy.expired,
          VisitError.notFound => VisitCopy.notFound,
          VisitError.conflict => VisitCopy.conflict,
          VisitError.invalid => VisitCopy.invalid,
          VisitError.unavailable => VisitCopy.unavailable,
          VisitError.unknownOutcome => VisitCopy.unknown,
          null => null,
        };
        return PopScope(
            canPop: !c.mutating,
            child: Scaffold(
                appBar: AppBar(
                    title: Text(label(VisitCopy.visits)),
                    actions: [
                      if (widget.onChangeLocation != null)
                        IconButton(
                            onPressed: widget.onChangeLocation,
                            icon: const Icon(Icons.swap_horiz)),
                      if (widget.onSignOut != null)
                        IconButton(
                            onPressed: widget.onSignOut,
                            icon: const Icon(Icons.logout)),
                    ],
                    bottom: PreferredSize(
                        preferredSize: Size.fromHeight(
                            MediaQuery.textScalerOf(context).scale(20) * 2 + 8),
                        child: ActiveContextHeader(
                            tenant: c.tenantName, location: c.locationName))),
                body: !allows('visit.read')
                    ? Center(child: Text(label(VisitCopy.forbidden)))
                    : SingleChildScrollView(
                        padding: const EdgeInsets.all(16),
                        child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              if (c.busy) const LinearProgressIndicator(),
                              if (error != null)
                                Semantics(
                                    liveRegion: true,
                                    child: Text(label(error))),
                              if (page == 'list')
                                list()
                              else if (page == 'edit')
                                form()
                              else if (page == 'lifecycle')
                                lifecycleForm()
                              else if (c.selected case final visit?
                                  when page == 'amend' && canAmend(visit))
                                amendmentForm(visit)
                              else if (c.selected case final visit?
                                  when page == 'transfer')
                                VisitTransferForm(
                                  key: ValueKey(visit.id),
                                  controller: c,
                                  visit: visit,
                                  onSubmit: (destination, fields) =>
                                      submitTransfer(
                                          visit, destination, fields),
                                  onBack: () => setState(() => page = 'detail'),
                                )
                              else
                                detail(),
                            ]))));
      });
}

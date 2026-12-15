import 'package:material_ui/material_ui.dart';
import '../ui_service/appointment_controller.dart';
import '../ui_service/tenant_administration_controller.dart';
import 'shell.dart';
import 'business_copy.dart';
import 'intake_copy.dart';

class AppointmentScreen extends StatefulWidget {
  const AppointmentScreen(
      {super.key,
      required this.controller,
      this.administration,
      this.startInCreate = false,
      this.showIntake = false,
      this.onChangeLocation,
      this.onSignOut});
  final AppointmentController controller;
  final TenantAdministrationController? administration;
  final bool startInCreate;
  final bool showIntake;
  final VoidCallback? onChangeLocation, onSignOut;
  @override
  State<AppointmentScreen> createState() => _AppointmentScreenState();
}

class _AppointmentScreenState extends State<AppointmentScreen> {
  final name = TextEditingController(),
      phone = TextEditingController(),
      reason = TextEditingController();
  final plate = TextEditingController(), scheduled = TextEditingController();
  final start = TextEditingController(),
      end = TextEditingController(),
      customerQuery = TextEditingController(),
      vehicleQuery = TextEditingController();
  late String page = widget.startInCreate ? 'form' : 'list';
  String? location, customerId, vehicleId;
  bool editing = false, confirming = false;
  late int revision;
  bool allows(String key) => widget.administration?.allows(key) ?? true;
  List<TextEditingController> get fields => [
        name,
        phone,
        reason,
        plate,
        scheduled,
        start,
        end,
        customerQuery,
        vehicleQuery
      ];
  @override
  void initState() {
    super.initState();
    revision = widget.controller.revision;
    widget.controller.addListener(contextChanged);
    widget.administration?.addListener(accessChanged);
    if (!widget.startInCreate) widget.controller.search();
  }

  void accessChanged() {
    if (confirming && !allows('appointment.cancel')) {
      setState(() => confirming = false);
    }
  }

  void contextChanged() {
    if (revision == widget.controller.revision) return;
    revision = widget.controller.revision;
    for (final field in fields) {
      field.clear();
    }
    setState(() {
      page = 'list';
      location = null;
      customerId = null;
      vehicleId = null;
      editing = false;
      confirming = false;
    });
  }

  @override
  void dispose() {
    widget.controller.removeListener(contextChanged);
    widget.administration?.removeListener(accessChanged);
    widget.controller.cancelPending();
    for (final field in fields) {
      field.dispose();
    }
    super.dispose();
  }

  Future<void> open(String id) async {
    if (await widget.controller.open(id) && mounted) {
      setState(() {
        page = 'detail';
        confirming = false;
      });
    }
  }

  void form({bool edit = false}) {
    if (widget.controller.busy) return;
    final value = widget.controller.selected;
    widget.controller.cancelPending();
    name.text = edit ? value?.contactName ?? '' : '';
    phone.text = edit ? value?.contactPhone ?? '' : '';
    reason.text = edit ? value?.reason ?? '' : '';
    plate.text = edit ? value?.plateHint ?? '' : '';
    // Keep the exact server string until the user explicitly changes it.
    scheduled.text = edit ? value?.scheduledAt ?? '' : '';
    customerQuery.clear();
    vehicleQuery.clear();
    setState(() {
      editing = edit;
      customerId = edit ? value?.customerId : null;
      vehicleId = edit ? value?.vehicleId : null;
      page = 'form';
    });
  }

  Future<void> save() async {
    if (widget.controller.busy ||
        !allows('appointment.read') ||
        !allows(editing ? 'appointment.update' : 'appointment.create')) {
      return;
    }
    if (name.text.trim().isEmpty ||
        phone.text.trim().isEmpty ||
        reason.text.trim().isEmpty ||
        !RegExp(r'^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$')
            .hasMatch(scheduled.text)) {
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(
          content: Semantics(
              liveRegion: true,
              child: Text(
                  appointmentCopy(context, AppointmentCopy.requiredFields)))));
      return;
    }
    final ok = await widget.controller.save({
      'contactName': name.text,
      'contactPhone': phone.text,
      'reason': reason.text,
      'plateHint': plate.text,
      'scheduledAt': scheduled.text,
      'customerId': customerId,
      'vehicleId': vehicleId,
    }, existing: editing ? widget.controller.selected : null);
    if (mounted && ok) setState(() => page = 'detail');
  }

  void backToList() {
    if (widget.controller.mutating) return;
    widget.controller.cancelPending();
    setState(() {
      page = 'list';
      confirming = false;
    });
    widget.controller.refreshList();
  }

  Widget list() =>
      Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Text(appointmentCopy(context, AppointmentCopy.filter)),
        Semantics(
            label: appointmentCopy(context, AppointmentCopy.locationFilter),
            child: DropdownButton<String>(
                value: location ?? '',
                items: [
                  DropdownMenuItem(
                      value: '',
                      child: Text(appointmentCopy(
                          context, AppointmentCopy.allLocations))),
                  for (final option in widget.controller.locations)
                    DropdownMenuItem(value: option.id, child: Text(option.name))
                ],
                onChanged: (value) =>
                    setState(() => location = value == '' ? null : value))),
        TextField(
            controller: start,
            decoration: InputDecoration(
                labelText: appointmentCopy(context, AppointmentCopy.from))),
        TextField(
            controller: end,
            decoration: InputDecoration(
                labelText: appointmentCopy(context, AppointmentCopy.to))),
        TextButton(
            onPressed: widget.controller.busy
                ? null
                : () => widget.controller.search(
                    locationId: location,
                    start: start.text.isEmpty ? null : start.text,
                    end: end.text.isEmpty ? null : end.text),
            child: Text(appointmentCopy(context, AppointmentCopy.apply))),
        if (allows('appointment.create'))
          TextButton(
              onPressed: widget.controller.busy ? null : () => form(),
              child: Text(appointmentCopy(context, AppointmentCopy.create))),
        if (!widget.controller.busy &&
            widget.controller.items.isEmpty &&
            widget.controller.error == null)
          Text(appointmentCopy(context, AppointmentCopy.empty)),
        for (final item in widget.controller.items)
          ListTile(
              title: Text(item.contactName),
              subtitle: Text(
                  '${item.localTime} · ${businessStatus(context, item.status)} · ${appointmentCopy(context, AppointmentCopy.location)} ${item.locationId}'),
              onTap: widget.controller.mutating ? null : () => open(item.id)),
        Wrap(children: [
          TextButton(
              onPressed: widget.controller.offset > 0
                  ? widget.controller.previousPage
                  : null,
              child: Text(appointmentCopy(context, AppointmentCopy.previous))),
          TextButton(
              onPressed:
                  widget.controller.canNext ? widget.controller.nextPage : null,
              child: Text(appointmentCopy(context, AppointmentCopy.next))),
        ]),
      ]);
  Widget detail() {
    final item = widget.controller.selected;
    if (item == null) {
      return Text(appointmentCopy(context, AppointmentCopy.noSelection));
    }
    final writable = item.status == 'scheduled' &&
        item.locationId == widget.controller.activeLocationId &&
        !widget.controller.busy;
    return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      Text(item.contactName, style: Theme.of(context).textTheme.headlineSmall),
      Text(item.contactPhone),
      Text(item.reason),
      Text(
          '${appointmentCopy(context, AppointmentCopy.scheduledLocally)}: ${item.localTime}'),
      Text(
          '${appointmentCopy(context, AppointmentCopy.status)}: ${businessStatus(context, item.status)}'),
      Text(
          '${appointmentCopy(context, AppointmentCopy.location)}: ${item.locationId}'),
      Text(
          '${appointmentCopy(context, AppointmentCopy.plate)}: ${item.plateHint ?? appointmentCopy(context, AppointmentCopy.notProvided)}'),
      Text(
          '${appointmentCopy(context, AppointmentCopy.customer)}: ${item.customerId ?? appointmentCopy(context, AppointmentCopy.notLinked)}'),
      Text(
          '${appointmentCopy(context, AppointmentCopy.vehicle)}: ${item.vehicleId ?? appointmentCopy(context, AppointmentCopy.notLinked)}'),
      if (widget.showIntake &&
          allows('visit.create') &&
          allows('customer.read') &&
          allows('vehicle.read') &&
          item.status == 'scheduled' &&
          (item.locationId != widget.controller.activeLocationId ||
              allows('appointment.update')))
        TextButton(
          onPressed: widget.controller.busy
              ? null
              : () async {
                  final revision = widget.controller.revision;
                  await Navigator.pushNamed(
                    context,
                    '/intake',
                    arguments: item.id,
                  );
                  if (!mounted) return;
                  if (widget.controller.revision == revision) {
                    await widget.controller.open(item.id);
                  }
                  if (mounted && widget.controller.activeLocationId != null) {
                    await widget.controller.refreshList();
                  }
                },
          child: Text(intakeCopy(context, IntakeCopy.start)),
        ),
      if (allows('appointment.update'))
        TextButton(
            onPressed: writable ? () => form(edit: true) : null,
            child: Text(appointmentCopy(context, AppointmentCopy.edit))),
      if (allows('appointment.cancel'))
        TextButton(
            onPressed:
                writable ? () => setState(() => confirming = true) : null,
            child: Text(appointmentCopy(context, AppointmentCopy.cancel))),
      if (confirming && allows('appointment.cancel')) ...[
        Text(appointmentCopy(context, AppointmentCopy.confirmQuestion)),
        TextButton(
            onPressed: widget.controller.busy
                ? null
                : () async {
                    if (!allows('appointment.cancel')) return;
                    final ok = await widget.controller.cancel();
                    if (mounted && ok) setState(() => confirming = false);
                  },
            child: Text(appointmentCopy(context, AppointmentCopy.confirm))),
        TextButton(
            onPressed: widget.controller.mutating
                ? null
                : () => setState(() => confirming = false),
            child: Text(appointmentCopy(context, AppointmentCopy.keep))),
      ],
      TextButton(
          onPressed: widget.controller.mutating ? null : () => open(item.id),
          child: Text(appointmentCopy(context, AppointmentCopy.reload))),
      TextButton(
          onPressed: widget.controller.mutating ? null : backToList,
          child: Text(appointmentCopy(context, AppointmentCopy.back))),
    ]);
  }

  Widget formBody() =>
      Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Text(appointmentCopy(
            context, editing ? AppointmentCopy.edit : AppointmentCopy.create)),
        TextField(
            controller: name,
            decoration: InputDecoration(
                labelText:
                    appointmentCopy(context, AppointmentCopy.contactName))),
        TextField(
            controller: phone,
            decoration: InputDecoration(
                labelText: appointmentCopy(context, AppointmentCopy.phone))),
        TextField(
            controller: reason,
            decoration: InputDecoration(
                labelText: appointmentCopy(context, AppointmentCopy.reason))),
        TextField(
            controller: plate,
            decoration: InputDecoration(
                labelText:
                    appointmentCopy(context, AppointmentCopy.plateOptional))),
        TextField(
            controller: scheduled,
            onChanged: (_) => setState(() {}),
            decoration: InputDecoration(
                labelText:
                    appointmentCopy(context, AppointmentCopy.scheduled))),
        Text(appointmentCopy(context, AppointmentCopy.offsetHelp)),
        if (RegExp(r'(?:Z|[+-]\d{2}:\d{2})$').hasMatch(scheduled.text) &&
            DateTime.tryParse(scheduled.text) != null)
          Text(
              '${appointmentCopy(context, AppointmentCopy.localTime)}: ${DateTime.parse(scheduled.text).toLocal()}'),
        TextField(
            controller: customerQuery,
            decoration: InputDecoration(
                labelText:
                    appointmentCopy(context, AppointmentCopy.findCustomer))),
        TextButton(
            onPressed: widget.controller.busy
                ? null
                : () => widget.controller.findCustomers(customerQuery.text),
            child: Text(
                appointmentCopy(context, AppointmentCopy.searchCustomers))),
        for (final customer in widget.controller.customers)
          ListTile(
              title: Text(customer.name),
              selected: customerId == customer.id,
              onTap: () => setState(() => customerId = customer.id)),
        Text(
            '${appointmentCopy(context, AppointmentCopy.customer)}: ${customerId ?? appointmentCopy(context, AppointmentCopy.notLinked)}'),
        TextButton(
            onPressed: () => setState(() => customerId = null),
            child:
                Text(appointmentCopy(context, AppointmentCopy.clearCustomer))),
        TextField(
            controller: vehicleQuery,
            decoration: InputDecoration(
                labelText:
                    appointmentCopy(context, AppointmentCopy.findVehicle))),
        TextButton(
            onPressed: widget.controller.busy
                ? null
                : () => widget.controller.findVehicles(vehicleQuery.text),
            child:
                Text(appointmentCopy(context, AppointmentCopy.searchVehicles))),
        for (final vehicle in widget.controller.vehicles)
          ListTile(
              title: Text(vehicle.plate),
              selected: vehicleId == vehicle.id,
              onTap: () => setState(() => vehicleId = vehicle.id)),
        Text(
            '${appointmentCopy(context, AppointmentCopy.vehicle)}: ${vehicleId ?? appointmentCopy(context, AppointmentCopy.notLinked)}'),
        TextButton(
            onPressed: () => setState(() => vehicleId = null),
            child:
                Text(appointmentCopy(context, AppointmentCopy.clearVehicle))),
        TextButton(
            onPressed: widget.controller.busy ? null : save,
            child: Text(appointmentCopy(context, AppointmentCopy.save))),
        TextButton(
            onPressed: widget.controller.mutating
                ? null
                : () {
                    if (!editing) {
                      backToList();
                    } else {
                      widget.controller.cancelPending();
                      setState(() => page = 'detail');
                    }
                  },
            child: Text(appointmentCopy(context, AppointmentCopy.cancelEdit))),
      ]);
  @override
  Widget build(BuildContext context) => ListenableBuilder(
        listenable: Listenable.merge([
          widget.controller,
          if (widget.administration != null) widget.administration!
        ]),
        builder: (context, _) => PopScope(
          canPop: !widget.controller.mutating,
          child: Scaffold(
            appBar: AppBar(
                title: Text(
                    appointmentCopy(context, AppointmentCopy.appointments)),
                actions: [
                  if (widget.onChangeLocation != null)
                    IconButton(
                        onPressed: widget.controller.mutating
                            ? null
                            : widget.onChangeLocation,
                        icon: const Icon(Icons.swap_horiz),
                        tooltip: appointmentCopy(
                            context, AppointmentCopy.changeContext)),
                  if (widget.onSignOut != null)
                    IconButton(
                        onPressed: widget.controller.mutating
                            ? null
                            : widget.onSignOut,
                        icon: const Icon(Icons.logout),
                        tooltip:
                            appointmentCopy(context, AppointmentCopy.signOut)),
                ],
                bottom: PreferredSize(
                    preferredSize: Size.fromHeight(
                        MediaQuery.textScalerOf(context).scale(20) * 2 + 8),
                    child: ActiveContextHeader(
                        tenant: widget.controller.tenantName,
                        location: widget.controller.locationName))),
            body: SingleChildScrollView(
                padding: const EdgeInsets.all(16),
                child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      if (widget.controller.busy)
                        const LinearProgressIndicator(),
                      if (widget.controller.error != null)
                        Semantics(
                            liveRegion: true,
                            child: Text(appointmentCopy(
                                context,
                                switch (widget.controller.error!) {
                                  AppointmentError.contextRequired =>
                                    AppointmentCopy.contextRequired,
                                  AppointmentError.sessionExpired =>
                                    AppointmentCopy.sessionExpired,
                                  AppointmentError.forbidden =>
                                    AppointmentCopy.forbidden,
                                  AppointmentError.conflict =>
                                    AppointmentCopy.conflict,
                                  AppointmentError.invalid =>
                                    AppointmentCopy.invalid,
                                  AppointmentError.unavailable =>
                                    AppointmentCopy.unavailable,
                                }))),
                      if (!allows('appointment.read'))
                        Text(appointmentCopy(
                            context, AppointmentCopy.accessUnavailable))
                      else if (widget.controller.reloadId != null) ...[
                        Text(appointmentCopy(
                            context, AppointmentCopy.reloadWarning)),
                        TextButton(
                            onPressed: widget.controller.busy
                                ? null
                                : () => open(widget.controller.reloadId!),
                            child: Text(appointmentCopy(
                                context, AppointmentCopy.reloadAppointment))),
                      ] else if (page == 'list')
                        list()
                      else if (page == 'detail')
                        detail()
                      else if (!allows(editing
                          ? 'appointment.update'
                          : 'appointment.create'))
                        Text(appointmentCopy(
                            context, AppointmentCopy.changesForbidden))
                      else
                        formBody(),
                    ])),
          ),
        ),
      );
}

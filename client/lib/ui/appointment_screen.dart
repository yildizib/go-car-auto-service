import 'package:material_ui/material_ui.dart';
import '../ui_service/appointment_controller.dart';
import '../ui_service/tenant_administration_controller.dart';
import 'shell.dart';

class AppointmentScreen extends StatefulWidget {
  const AppointmentScreen(
      {super.key,
      required this.controller,
      this.administration,
      this.onChangeLocation,
      this.onSignOut});
  final AppointmentController controller;
  final TenantAdministrationController? administration;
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
  String page = 'list';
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
    widget.controller.search();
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
        !allows(editing ? 'appointment.update' : 'appointment.create')) {
      return;
    }
    if (name.text.trim().isEmpty ||
        phone.text.trim().isEmpty ||
        reason.text.trim().isEmpty ||
        !RegExp(r'^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$')
            .hasMatch(scheduled.text)) {
      ScaffoldMessenger.of(context).showSnackBar(const SnackBar(
          content: Text(
              'Enter required fields and an offset-bearing time with seconds')));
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
        const Text('Filter appointments'),
        DropdownButton<String>(
            value: location ?? '',
            items: [
              const DropdownMenuItem(value: '', child: Text('All locations')),
              for (final option in widget.controller.locations)
                DropdownMenuItem(value: option.id, child: Text(option.name))
            ],
            onChanged: (value) =>
                setState(() => location = value == '' ? null : value)),
        TextField(
            controller: start,
            decoration: const InputDecoration(
                labelText: 'From (ISO timestamp with offset, inclusive)')),
        TextField(
            controller: end,
            decoration: const InputDecoration(
                labelText: 'To (ISO timestamp with offset, exclusive)')),
        TextButton(
            onPressed: widget.controller.busy
                ? null
                : () => widget.controller.search(
                    locationId: location,
                    start: start.text.isEmpty ? null : start.text,
                    end: end.text.isEmpty ? null : end.text),
            child: const Text('Apply filters')),
        if (allows('appointment.create'))
          TextButton(
              onPressed: widget.controller.busy ? null : () => form(),
              child: const Text('New appointment')),
        if (!widget.controller.busy &&
            widget.controller.items.isEmpty &&
            widget.controller.error == null)
          const Text('No appointments found'),
        for (final item in widget.controller.items)
          ListTile(
              title: Text(item.contactName),
              subtitle: Text(
                  '${item.localTime} · ${item.status} · location ${item.locationId}'),
              onTap: widget.controller.mutating ? null : () => open(item.id)),
        Row(children: [
          TextButton(
              onPressed: widget.controller.offset > 0
                  ? widget.controller.previousPage
                  : null,
              child: const Text('Previous')),
          TextButton(
              onPressed:
                  widget.controller.canNext ? widget.controller.nextPage : null,
              child: const Text('Next')),
        ]),
      ]);
  Widget detail() {
    final item = widget.controller.selected;
    if (item == null) return const Text('No appointment selected');
    final writable = item.status == 'scheduled' &&
        item.locationId == widget.controller.activeLocationId &&
        !widget.controller.busy;
    return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      Text(item.contactName, style: Theme.of(context).textTheme.headlineSmall),
      Text(item.contactPhone),
      Text(item.reason),
      Text('Scheduled locally: ${item.localTime}'),
      Text('Status: ${item.status}'),
      Text('Location: ${item.locationId}'),
      Text('Plate: ${item.plateHint ?? 'Not provided'}'),
      Text('Customer: ${item.customerId ?? 'Not linked'}'),
      Text('Vehicle: ${item.vehicleId ?? 'Not linked'}'),
      if (allows('appointment.update'))
        TextButton(
            onPressed: writable ? () => form(edit: true) : null,
            child: const Text('Edit appointment')),
      if (allows('appointment.cancel'))
        TextButton(
            onPressed:
                writable ? () => setState(() => confirming = true) : null,
            child: const Text('Cancel appointment')),
      if (confirming && allows('appointment.cancel')) ...[
        const Text(
            'Confirm cancellation? The appointment will not be deleted.'),
        TextButton(
            onPressed: widget.controller.busy
                ? null
                : () async {
                    if (!allows('appointment.cancel')) return;
                    final ok = await widget.controller.cancel();
                    if (mounted && ok) setState(() => confirming = false);
                  },
            child: const Text('Confirm cancellation')),
        TextButton(
            onPressed: widget.controller.mutating
                ? null
                : () => setState(() => confirming = false),
            child: const Text('Keep appointment')),
      ],
      TextButton(
          onPressed: widget.controller.mutating ? null : () => open(item.id),
          child: const Text('Reload')),
      TextButton(
          onPressed: widget.controller.mutating ? null : backToList,
          child: const Text('Back to appointments')),
    ]);
  }

  Widget formBody() =>
      Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Text(editing ? 'Edit appointment' : 'New appointment'),
        TextField(
            controller: name,
            decoration: const InputDecoration(labelText: 'Contact name')),
        TextField(
            controller: phone,
            decoration: const InputDecoration(labelText: 'Phone')),
        TextField(
            controller: reason,
            decoration: const InputDecoration(labelText: 'Reason')),
        TextField(
            controller: plate,
            decoration: const InputDecoration(labelText: 'Plate (optional)')),
        TextField(
            controller: scheduled,
            onChanged: (_) => setState(() {}),
            decoration: const InputDecoration(
                labelText: 'Scheduled time (e.g. 2026-11-26T11:30:00+03:00)')),
        const Text(
            'Enter a time with seconds and an explicit UTC offset or Z.'),
        if (RegExp(r'(?:Z|[+-]\d{2}:\d{2})$').hasMatch(scheduled.text) &&
            DateTime.tryParse(scheduled.text) != null)
          Text('Local time: ${DateTime.parse(scheduled.text).toLocal()}'),
        TextField(
            controller: customerQuery,
            decoration:
                const InputDecoration(labelText: 'Find customer (optional)')),
        TextButton(
            onPressed: widget.controller.busy
                ? null
                : () => widget.controller.findCustomers(customerQuery.text),
            child: const Text('Search customers')),
        for (final customer in widget.controller.customers)
          ListTile(
              title: Text(customer.name),
              selected: customerId == customer.id,
              onTap: () => setState(() => customerId = customer.id)),
        Text('Customer: ${customerId ?? 'Not linked'}'),
        TextButton(
            onPressed: () => setState(() => customerId = null),
            child: const Text('Clear customer')),
        TextField(
            controller: vehicleQuery,
            decoration:
                const InputDecoration(labelText: 'Find vehicle (optional)')),
        TextButton(
            onPressed: widget.controller.busy
                ? null
                : () => widget.controller.findVehicles(vehicleQuery.text),
            child: const Text('Search vehicles')),
        for (final vehicle in widget.controller.vehicles)
          ListTile(
              title: Text(vehicle.plate),
              selected: vehicleId == vehicle.id,
              onTap: () => setState(() => vehicleId = vehicle.id)),
        Text('Vehicle: ${vehicleId ?? 'Not linked'}'),
        TextButton(
            onPressed: () => setState(() => vehicleId = null),
            child: const Text('Clear vehicle')),
        TextButton(
            onPressed: widget.controller.busy ? null : save,
            child: const Text('Save appointment')),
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
            child: const Text('Cancel editing')),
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
                title: const Text('Appointments'),
                actions: [
                  if (widget.onChangeLocation != null)
                    IconButton(
                        onPressed: widget.controller.mutating
                            ? null
                            : widget.onChangeLocation,
                        icon: const Icon(Icons.swap_horiz),
                        tooltip: 'Change tenant or location'),
                  if (widget.onSignOut != null)
                    IconButton(
                        onPressed: widget.controller.mutating
                            ? null
                            : widget.onSignOut,
                        icon: const Icon(Icons.logout),
                        tooltip: 'Sign out'),
                ],
                bottom: PreferredSize(
                    preferredSize: const Size.fromHeight(48),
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
                        Text(widget.controller.error!),
                      if (!allows('appointment.read'))
                        const Text('Appointment access unavailable')
                      else if (widget.controller.reloadId != null) ...[
                        const Text('Reload appointment before making changes.'),
                        TextButton(
                            onPressed: widget.controller.busy
                                ? null
                                : () => open(widget.controller.reloadId!),
                            child: const Text('Reload appointment')),
                      ] else if (page == 'list')
                        list()
                      else if (page == 'detail')
                        detail()
                      else if (!allows(editing
                          ? 'appointment.update'
                          : 'appointment.create'))
                        const Text('Appointment changes are not permitted')
                      else
                        formBody(),
                    ])),
          ),
        ),
      );
}

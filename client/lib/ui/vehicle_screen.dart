import 'package:material_ui/material_ui.dart';

import '../ui_service/vehicle_controller.dart';
import 'shell.dart';

class VehicleScreen extends StatefulWidget {
  const VehicleScreen({
    super.key,
    required this.controller,
    this.onChangeLocation,
    this.onSignOut,
  });
  final VehicleController controller;
  final VoidCallback? onChangeLocation;
  final VoidCallback? onSignOut;
  @override
  State<VehicleScreen> createState() => _VehicleScreenState();
}

class _VehicleScreenState extends State<VehicleScreen> {
  final search = TextEditingController(), plate = TextEditingController();
  final country = TextEditingController(), vin = TextEditingController();
  final make = TextEditingController(), model = TextEditingController();
  final customerQuery = TextEditingController();
  String page = 'list', status = 'active';
  bool editing = false, changingCustomer = false;
  String? chosenCustomerId, chosenCustomerName;
  late int revision;

  @override
  void initState() {
    super.initState();
    revision = widget.controller.contextRevision;
    widget.controller.addListener(contextChanged);
    widget.controller.search('');
  }

  List<TextEditingController> get fields => [
        search,
        plate,
        country,
        vin,
        make,
        model,
        customerQuery,
      ];
  void contextChanged() {
    if (revision == widget.controller.contextRevision) return;
    revision = widget.controller.contextRevision;
    for (final field in fields) {
      field.clear();
    }
    setState(() {
      page = 'list';
      status = 'active';
      editing = false;
      changingCustomer = false;
      chosenCustomerId = null;
      chosenCustomerName = null;
    });
  }

  @override
  void dispose() {
    widget.controller.removeListener(contextChanged);
    widget.controller.clearChoices();
    for (final field in fields) {
      field.dispose();
    }
    super.dispose();
  }

  void form({bool edit = false}) {
    final vehicle = widget.controller.selected;
    widget.controller.clearChoices();
    plate.text = edit ? vehicle?.plate ?? '' : '';
    country.text = edit ? vehicle?.plateCountry ?? '' : '';
    vin.text = edit ? vehicle?.vin ?? '' : '';
    make.text = edit ? vehicle?.make ?? '' : '';
    model.text = edit ? vehicle?.model ?? '' : '';
    customerQuery.clear();
    setState(() {
      editing = edit;
      status = edit ? vehicle?.status ?? 'active' : 'active';
      chosenCustomerId = null;
      chosenCustomerName = null;
      page = 'form';
    });
  }

  Future<void> open(String id) async {
    final success = await widget.controller.open(id);
    if (mounted && success) setState(() => page = 'detail');
  }

  Future<void> save() async {
    if (plate.text.trim().isEmpty || (!editing && chosenCustomerId == null)) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Enter a plate and select a customer')),
      );
      return;
    }
    final success = await widget.controller.save(
      {
        'plate': plate.text,
        'plateCountry': country.text,
        'vin': vin.text,
        'make': make.text,
        'model': model.text,
        'status': status,
      },
      chosenCustomerId ?? '',
      existing: editing ? widget.controller.selected : null,
    );
    if (mounted && success) setState(() => page = 'detail');
  }

  Future<void> changeCustomer() async {
    final customer = chosenCustomerId;
    if (customer == null) return;
    final success = await widget.controller.associate(customer);
    if (mounted && success) {
      setState(() {
        changingCustomer = false;
        chosenCustomerId = null;
        chosenCustomerName = null;
      });
    }
  }

  Widget customerPicker() => Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          TextField(
            controller: customerQuery,
            decoration: const InputDecoration(labelText: 'Search customers'),
          ),
          TextButton(
            onPressed: widget.controller.busy
                ? null
                : () => widget.controller.findCustomers(customerQuery.text),
            child: const Text('Find customers'),
          ),
          for (final customer in widget.controller.customers)
            ListTile(
              title: Text(customer.name),
              subtitle: Text('Customer ${customer.id}'),
              selected: chosenCustomerId == customer.id,
              onTap: () => setState(() {
                chosenCustomerId = customer.id;
                chosenCustomerName = customer.name;
              }),
            ),
          if (chosenCustomerId != null)
            Text(
              'Selected customer: $chosenCustomerName ($chosenCustomerId)',
            ),
        ],
      );
  Widget list() => Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          TextField(
            controller: search,
            decoration: const InputDecoration(labelText: 'Search plate or VIN'),
          ),
          TextButton(
            onPressed: () => widget.controller.search(search.text),
            child: const Text('Search'),
          ),
          TextButton(onPressed: () => form(), child: const Text('New vehicle')),
          for (final item in widget.controller.items)
            ListTile(
              title: Text(item.plate),
              subtitle: Text(item.vin ?? 'No VIN'),
              onTap: () => open(item.id),
            ),
          if (!widget.controller.busy &&
              widget.controller.error == null &&
              widget.controller.items.isEmpty)
            const Text('No vehicles found'),
          Row(
            children: [
              TextButton(
                onPressed: widget.controller.offset > 0
                    ? widget.controller.previousPage
                    : null,
                child: const Text('Previous'),
              ),
              TextButton(
                onPressed: widget.controller.canNext
                    ? widget.controller.nextPage
                    : null,
                child: const Text('Next'),
              ),
            ],
          ),
        ],
      );
  Widget detail() {
    final vehicle = widget.controller.selected;
    if (vehicle == null) return const Text('No vehicle selected');
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(vehicle.plate, style: Theme.of(context).textTheme.headlineSmall),
        Text('VIN: ${vehicle.vin ?? 'Not provided'}'),
        Text('Country: ${vehicle.plateCountry ?? 'Not provided'}'),
        Text('${vehicle.make ?? ''} ${vehicle.model ?? ''}'),
        Text('Status: ${vehicle.status}'),
        if (vehicle.delivered == true)
          const Text('Delivered: changes require an amendment.'),
        TextButton(
          onPressed: vehicle.delivered == false && !widget.controller.busy
              ? () => form(edit: true)
              : null,
          child: const Text('Edit vehicle'),
        ),
        TextButton(
          onPressed: vehicle.delivered == false && !widget.controller.busy
              ? () => setState(() {
                    widget.controller.clearChoices();
                    changingCustomer = true;
                    chosenCustomerId = null;
                    chosenCustomerName = null;
                  })
              : null,
          child: const Text('Change customer'),
        ),
        if (changingCustomer) ...[
          customerPicker(),
          if (chosenCustomerId != null)
            Text(
              'Confirm changing the primary customer to $chosenCustomerName?',
            ),
          TextButton(
            onPressed: chosenCustomerId == null || widget.controller.busy
                ? null
                : changeCustomer,
            child: const Text('Confirm customer change'),
          ),
          TextButton(
            onPressed: () => setState(() {
              widget.controller.clearChoices();
              changingCustomer = false;
              chosenCustomerId = null;
              chosenCustomerName = null;
            }),
            child: const Text('Cancel customer change'),
          ),
        ],
        const Text('Customer association history'),
        for (final association in vehicle.associations)
          ListTile(
            title: Text(
              'Customer ${association.customerId}${association.validTo == null ? ' (current)' : ''}',
            ),
            subtitle: Text(
              '${association.validFrom.toLocal()} — ${association.validTo?.toLocal() ?? 'present'}',
            ),
          ),
        TextButton(
          onPressed: () => open(vehicle.id),
          child: const Text('Reload'),
        ),
        TextButton(
          onPressed: () => setState(() {
            widget.controller.clearChoices();
            page = 'list';
          }),
          child: const Text('Back to vehicles'),
        ),
      ],
    );
  }

  Widget vehicleForm() => Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(editing ? 'Edit vehicle' : 'New vehicle'),
          TextField(
            controller: plate,
            decoration: const InputDecoration(labelText: 'Plate (free text)'),
          ),
          TextField(
            controller: country,
            decoration: const InputDecoration(
              labelText: 'Plate country (optional)',
            ),
          ),
          TextField(
            controller: vin,
            decoration: const InputDecoration(labelText: 'VIN (optional)'),
          ),
          const Text(
            'Warning: without a VIN, identifying duplicate vehicles is less reliable.',
          ),
          TextField(
            controller: make,
            decoration: const InputDecoration(labelText: 'Make (optional)'),
          ),
          TextField(
            controller: model,
            decoration: const InputDecoration(labelText: 'Model (optional)'),
          ),
          DropdownButton<String>(
            value: status,
            items: const [
              DropdownMenuItem(value: 'active', child: Text('Active')),
              DropdownMenuItem(value: 'inactive', child: Text('Inactive')),
            ],
            onChanged: (value) => setState(() => status = value ?? status),
          ),
          TextButton(
            onPressed: widget.controller.busy
                ? null
                : () => widget.controller.findMatches(plate.text, vin.text),
            child: const Text('Find possible matches'),
          ),
          const Text('Possible matches (records are not merged)'),
          for (final match in widget.controller.matches)
            ListTile(
              title: Text(match.plate),
              subtitle: Text(match.vin ?? 'No VIN'),
              onTap: () => open(match.id),
            ),
          if (!editing) ...[
            const Text('Select primary customer'),
            customerPicker(),
          ],
          TextButton(
            onPressed: widget.controller.busy ? null : save,
            child: const Text('Save vehicle'),
          ),
          TextButton(
            onPressed: () => setState(() {
              widget.controller.clearChoices();
              page = editing ? 'detail' : 'list';
            }),
            child: const Text('Cancel'),
          ),
        ],
      );
  @override
  Widget build(BuildContext context) => ListenableBuilder(
        listenable: widget.controller,
        builder: (context, _) => Scaffold(
          appBar: AppBar(
            title: const Text('Vehicles'),
            actions: [
              if (widget.onChangeLocation != null)
                IconButton(
                  onPressed: widget.onChangeLocation,
                  icon: const Icon(Icons.swap_horiz),
                  tooltip: 'Change tenant or location',
                ),
              if (widget.onSignOut != null)
                IconButton(
                  onPressed: widget.onSignOut,
                  icon: const Icon(Icons.logout),
                  tooltip: 'Sign out',
                ),
            ],
            bottom: PreferredSize(
              preferredSize: const Size.fromHeight(48),
              child: ActiveContextHeader(
                tenant: widget.controller.tenantName,
                location: widget.controller.locationName,
              ),
            ),
          ),
          body: SingleChildScrollView(
            padding: const EdgeInsets.all(16),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                if (widget.controller.busy) const LinearProgressIndicator(),
                if (widget.controller.error != null)
                  Text(widget.controller.error!),
                if (widget.controller.reloadId != null) ...[
                  const Text('Reload vehicle details before making changes.'),
                  TextButton(
                    onPressed: widget.controller.busy
                        ? null
                        : () => open(widget.controller.reloadId!),
                    child: const Text('Reload vehicle'),
                  ),
                ] else if (page == 'list')
                  list()
                else if (page == 'detail')
                  detail()
                else
                  vehicleForm(),
              ],
            ),
          ),
        ),
      );
}

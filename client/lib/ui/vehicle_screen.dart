import 'package:material_ui/material_ui.dart';

import '../ui_service/vehicle_controller.dart';
import '../ui_service/tenant_administration_controller.dart';
import 'shell.dart';
import 'business_copy.dart';
import 'amendment_form.dart';

class VehicleScreen extends StatefulWidget {
  const VehicleScreen({
    super.key,
    required this.controller,
    this.administration,
    this.onChangeLocation,
    this.onSignOut,
    this.historyAction,
  });
  final VehicleController controller;
  final TenantAdministrationController? administration;
  final VoidCallback? onChangeLocation;
  final VoidCallback? onSignOut;
  final Widget Function(String id, String name)? historyAction;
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

  void form({bool edit = false, bool amendment = false}) {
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
      page = amendment ? 'amend' : 'form';
    });
  }

  Future<void> open(String id) async {
    final success = await widget.controller.open(id);
    if (mounted && success) setState(() => page = 'detail');
  }

  Future<void> save() async {
    if (plate.text.trim().isEmpty || (!editing && chosenCustomerId == null)) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
            content: Semantics(
                liveRegion: true,
                child: Text(vehicleCopy(context, VehicleCopy.requiredFields)))),
      );
      return;
    }
    final success = await widget.controller.save(
      masterPayload(),
      chosenCustomerId ?? '',
      existing: editing ? widget.controller.selected : null,
    );
    if (mounted && success) setState(() => page = 'detail');
  }

  Map<String, Object?> masterPayload() => {
        'plate': plate.text,
        'plateCountry': country.text,
        'vin': vin.text,
        'make': make.text,
        'model': model.text,
        'status': status,
      };

  bool canAmend(Vehicle? vehicle) =>
      vehicle?.delivered == true &&
      widget.administration?.allows('vehicle.read') == true &&
      widget.administration?.allows('vehicle.amend_delivered') == true;

  String amendmentTitle() => amendmentCopy(context, 'Amend delivered vehicle',
      'Teslim edilmiş aracı düzelt', 'Corregir vehículo entregado');

  Widget amendmentForm(Vehicle vehicle) => AmendmentForm(
        key: ValueKey(vehicle),
        title: amendmentTitle(),
        editor:
            Column(children: masterFields(enabled: !widget.controller.busy)),
        labels: {
          'plate': vehicleCopy(context, VehicleCopy.plate),
          'plateCountry': vehicleCopy(context, VehicleCopy.plateCountry),
          'vin': vehicleCopy(context, VehicleCopy.vin),
          'make': vehicleCopy(context, VehicleCopy.make),
          'model': vehicleCopy(context, VehicleCopy.model),
          'status': vehicleCopy(context, VehicleCopy.status),
        },
        formatValue: (key, value) =>
            key == 'status' ? businessStatus(context, value) : value,
        busy: widget.controller.busy,
        onPreview: () =>
            widget.controller.previewAmendment(vehicle, masterPayload()),
        onSubmit: (preview, reason) async {
          if (!canAmend(vehicle)) return false;
          final ok = await widget.controller.amend(vehicle, preview, reason);
          if (mounted &&
              page == 'amend' &&
              (ok || !identical(widget.controller.selected, vehicle))) {
            setState(() => page = 'detail');
          }
          return ok;
        },
        onBack: () => setState(() => page = 'detail'),
      );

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
            decoration: InputDecoration(
                labelText: vehicleCopy(context, VehicleCopy.searchCustomers)),
          ),
          TextButton(
            onPressed: widget.controller.busy
                ? null
                : () => widget.controller.findCustomers(customerQuery.text),
            child: Text(vehicleCopy(context, VehicleCopy.findCustomers)),
          ),
          for (final customer in widget.controller.customers)
            ListTile(
              title: Text(customer.name),
              subtitle: Text(
                  '${vehicleCopy(context, VehicleCopy.customer)} ${customer.id}'),
              selected: chosenCustomerId == customer.id,
              onTap: () => setState(() {
                chosenCustomerId = customer.id;
                chosenCustomerName = customer.name;
              }),
            ),
          if (chosenCustomerId != null)
            Text(
              '${vehicleCopy(context, VehicleCopy.selectedCustomer)}: $chosenCustomerName ($chosenCustomerId)',
            ),
        ],
      );
  Widget list() => Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          TextField(
            controller: search,
            decoration: InputDecoration(
                labelText: vehicleCopy(context, VehicleCopy.searchPlateVin)),
          ),
          TextButton(
            onPressed: () => widget.controller.search(search.text),
            child: Text(vehicleCopy(context, VehicleCopy.search)),
          ),
          TextButton(
              onPressed: () => form(),
              child: Text(vehicleCopy(context, VehicleCopy.newVehicle))),
          for (final item in widget.controller.items)
            ListTile(
              title: Text(item.plate),
              subtitle:
                  Text(item.vin ?? vehicleCopy(context, VehicleCopy.noVin)),
              onTap: () => open(item.id),
            ),
          if (!widget.controller.busy &&
              widget.controller.error == null &&
              widget.controller.items.isEmpty)
            Text(vehicleCopy(context, VehicleCopy.noVehicles)),
          Wrap(
            children: [
              TextButton(
                onPressed: widget.controller.offset > 0
                    ? widget.controller.previousPage
                    : null,
                child: Text(vehicleCopy(context, VehicleCopy.previous)),
              ),
              TextButton(
                onPressed: widget.controller.canNext
                    ? widget.controller.nextPage
                    : null,
                child: Text(vehicleCopy(context, VehicleCopy.next)),
              ),
            ],
          ),
        ],
      );
  Widget detail() {
    final vehicle = widget.controller.selected;
    if (vehicle == null) {
      return Text(vehicleCopy(context, VehicleCopy.noSelection));
    }
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(vehicle.plate, style: Theme.of(context).textTheme.headlineSmall),
        Text(
            'VIN: ${vehicle.vin ?? vehicleCopy(context, VehicleCopy.notProvided)}'),
        Text(
            '${vehicleCopy(context, VehicleCopy.country)}: ${vehicle.plateCountry ?? vehicleCopy(context, VehicleCopy.notProvided)}'),
        Text('${vehicle.make ?? ''} ${vehicle.model ?? ''}'),
        Text(
            '${vehicleCopy(context, VehicleCopy.status)}: ${businessStatus(context, vehicle.status)}'),
        if (vehicle.delivered == true)
          Text(vehicleCopy(context, VehicleCopy.delivered)),
        if (canAmend(vehicle))
          TextButton(
            onPressed: widget.controller.busy
                ? null
                : () => form(edit: true, amendment: true),
            child: Text(amendmentTitle()),
          ),
        if (widget.historyAction case final action?)
          action(vehicle.id, vehicle.plate),
        TextButton(
          onPressed: vehicle.delivered == false && !widget.controller.busy
              ? () => form(edit: true)
              : null,
          child: Text(vehicleCopy(context, VehicleCopy.edit)),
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
          child: Text(vehicleCopy(context, VehicleCopy.changeCustomer)),
        ),
        if (changingCustomer) ...[
          customerPicker(),
          if (chosenCustomerId != null)
            Text(
              '${vehicleCopy(context, VehicleCopy.confirmCustomerPrefix)}$chosenCustomerName${vehicleCopy(context, VehicleCopy.confirmCustomerSuffix)}',
            ),
          TextButton(
            onPressed: chosenCustomerId == null || widget.controller.busy
                ? null
                : changeCustomer,
            child: Text(vehicleCopy(context, VehicleCopy.confirmCustomer)),
          ),
          TextButton(
            onPressed: () => setState(() {
              widget.controller.clearChoices();
              changingCustomer = false;
              chosenCustomerId = null;
              chosenCustomerName = null;
            }),
            child: Text(vehicleCopy(context, VehicleCopy.cancelCustomer)),
          ),
        ],
        Text(vehicleCopy(context, VehicleCopy.history)),
        for (final association in vehicle.associations)
          ListTile(
            title: Text(
              '${vehicleCopy(context, VehicleCopy.customer)} ${association.customerId}${association.validTo == null ? ' (${vehicleCopy(context, VehicleCopy.current)})' : ''}',
            ),
            subtitle: Text(
              '${association.validFrom.toLocal()} — ${association.validTo?.toLocal() ?? vehicleCopy(context, VehicleCopy.present)}',
            ),
          ),
        TextButton(
          onPressed: () => open(vehicle.id),
          child: Text(vehicleCopy(context, VehicleCopy.reload)),
        ),
        TextButton(
          onPressed: () => setState(() {
            widget.controller.clearChoices();
            page = 'list';
          }),
          child: Text(vehicleCopy(context, VehicleCopy.back)),
        ),
      ],
    );
  }

  List<Widget> masterFields({bool enabled = true}) => [
        TextField(
          controller: plate,
          enabled: enabled,
          decoration: InputDecoration(
              labelText: vehicleCopy(context, VehicleCopy.plate)),
        ),
        TextField(
          controller: country,
          enabled: enabled,
          decoration: InputDecoration(
            labelText: vehicleCopy(context, VehicleCopy.plateCountry),
          ),
        ),
        TextField(
          controller: vin,
          enabled: enabled,
          decoration:
              InputDecoration(labelText: vehicleCopy(context, VehicleCopy.vin)),
        ),
        Text(vehicleCopy(context, VehicleCopy.vinWarning)),
        TextField(
          controller: make,
          enabled: enabled,
          decoration: InputDecoration(
              labelText: vehicleCopy(context, VehicleCopy.make)),
        ),
        TextField(
          controller: model,
          enabled: enabled,
          decoration: InputDecoration(
              labelText: vehicleCopy(context, VehicleCopy.model)),
        ),
        Semantics(
          label: vehicleCopy(context, VehicleCopy.vehicleStatus),
          child: DropdownButton<String>(
            value: status,
            items: [
              DropdownMenuItem(
                  value: 'active',
                  child: Text(businessStatus(context, 'active'))),
              DropdownMenuItem(
                  value: 'inactive',
                  child: Text(businessStatus(context, 'inactive'))),
            ],
            onChanged: enabled
                ? (value) => setState(() => status = value ?? status)
                : null,
          ),
        ),
      ];
  Widget vehicleForm() => Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(vehicleCopy(
              context, editing ? VehicleCopy.edit : VehicleCopy.newVehicle)),
          ...masterFields(),
          TextButton(
            onPressed: widget.controller.busy
                ? null
                : () => widget.controller.findMatches(plate.text, vin.text),
            child: Text(vehicleCopy(context, VehicleCopy.findMatches)),
          ),
          Text(vehicleCopy(context, VehicleCopy.matches)),
          for (final match in widget.controller.matches)
            ListTile(
              title: Text(match.plate),
              subtitle:
                  Text(match.vin ?? vehicleCopy(context, VehicleCopy.noVin)),
              onTap: () => open(match.id),
            ),
          if (!editing) ...[
            Text(vehicleCopy(context, VehicleCopy.primaryCustomer)),
            customerPicker(),
          ],
          TextButton(
            onPressed: widget.controller.busy ? null : save,
            child: Text(vehicleCopy(context, VehicleCopy.save)),
          ),
          TextButton(
            onPressed: () => setState(() {
              widget.controller.clearChoices();
              page = editing ? 'detail' : 'list';
            }),
            child: Text(vehicleCopy(context, VehicleCopy.cancel)),
          ),
        ],
      );
  @override
  Widget build(BuildContext context) => ListenableBuilder(
        listenable:
            Listenable.merge([widget.controller, widget.administration]),
        builder: (context, _) => Scaffold(
          appBar: AppBar(
            title: Text(vehicleCopy(context, VehicleCopy.vehicles)),
            actions: [
              if (widget.onChangeLocation != null)
                IconButton(
                  onPressed: widget.onChangeLocation,
                  icon: const Icon(Icons.swap_horiz),
                  tooltip: vehicleCopy(context, VehicleCopy.changeContext),
                ),
              if (widget.onSignOut != null)
                IconButton(
                  onPressed: widget.onSignOut,
                  icon: const Icon(Icons.logout),
                  tooltip: vehicleCopy(context, VehicleCopy.signOut),
                ),
            ],
            bottom: PreferredSize(
              preferredSize: Size.fromHeight(
                  MediaQuery.textScalerOf(context).scale(20) * 2 + 8),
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
                  Semantics(
                      liveRegion: true,
                      child: Text(vehicleCopy(
                          context,
                          switch (widget.controller.error!) {
                            VehicleError.contextRequired =>
                              VehicleCopy.contextRequired,
                            VehicleError.forbidden => VehicleCopy.forbidden,
                            VehicleError.conflict => VehicleCopy.conflict,
                            VehicleError.sessionExpired =>
                              VehicleCopy.sessionExpired,
                            VehicleError.unavailable => VehicleCopy.unavailable,
                            VehicleError.customerForbidden =>
                              VehicleCopy.customerForbidden,
                            VehicleError.customersUnavailable =>
                              VehicleCopy.customersUnavailable,
                            VehicleError.invalidAmendment =>
                              VehicleCopy.invalidAmendment,
                            VehicleError.unknownAmendmentOutcome =>
                              VehicleCopy.unknownAmendmentOutcome,
                          }))),
                if (widget.controller.reloadId != null) ...[
                  Text(vehicleCopy(context, VehicleCopy.reloadWarning)),
                  TextButton(
                    onPressed: widget.controller.busy
                        ? null
                        : () => open(widget.controller.reloadId!),
                    child:
                        Text(vehicleCopy(context, VehicleCopy.reloadVehicle)),
                  ),
                ] else if (page == 'list')
                  list()
                else if (page == 'detail')
                  detail()
                else if (page == 'amend')
                  if (widget.controller.selected case final vehicle?
                      when canAmend(vehicle))
                    amendmentForm(vehicle)
                  else
                    detail()
                else
                  vehicleForm(),
              ],
            ),
          ),
        ),
      );
}

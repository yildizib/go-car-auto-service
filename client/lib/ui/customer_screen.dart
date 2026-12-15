import 'package:material_ui/material_ui.dart';

import '../ui_service/customer_controller.dart';
import 'shell.dart';
import 'business_copy.dart';

class CustomerScreen extends StatefulWidget {
  const CustomerScreen(
      {super.key, required this.controller, this.historyAction});
  final CustomerController controller;
  final Widget Function(String id, String name)? historyAction;
  @override
  State<CustomerScreen> createState() => _CustomerScreenState();
}

class _CustomerScreenState extends State<CustomerScreen> {
  final search = TextEditingController();
  final first = TextEditingController(), last = TextEditingController();
  final organization = TextEditingController(), phone = TextEditingController();
  final email = TextEditingController(), nationalId = TextEditingController();
  final taxId = TextEditingController(), contactName = TextEditingController();
  final contactPhone = TextEditingController();
  String page = 'list', kind = 'person', status = 'active';
  bool editing = false;
  late int contextRevision;
  DialogRoute<Map<String, Object?>>? contactRoute;

  @override
  void initState() {
    super.initState();
    contextRevision = widget.controller.contextRevision;
    widget.controller.addListener(contextChanged);
    widget.controller.search('');
  }

  void contextChanged() {
    if (contextRevision == widget.controller.contextRevision) return;
    contextRevision = widget.controller.contextRevision;
    for (final field in [
      search,
      first,
      last,
      organization,
      phone,
      email,
      nationalId,
      taxId,
      contactName,
      contactPhone
    ]) {
      field.clear();
    }
    final route = contactRoute;
    if (route != null && route.isActive) route.navigator?.removeRoute(route);
    setState(() {
      page = 'list';
      kind = 'person';
      status = 'active';
      editing = false;
    });
  }

  @override
  void dispose() {
    widget.controller.removeListener(contextChanged);
    for (final controller in [
      search,
      first,
      last,
      organization,
      phone,
      email,
      nationalId,
      taxId,
      contactName,
      contactPhone,
    ]) {
      controller.dispose();
    }
    super.dispose();
  }

  void form({bool edit = false}) {
    final current = widget.controller.selected;
    first.text = edit ? current?.firstName ?? '' : '';
    last.text = edit ? current?.lastName ?? '' : '';
    organization.text = edit ? current?.organizationName ?? '' : '';
    phone.text = edit ? current?.phone ?? '' : '';
    email.text = edit ? current?.email ?? '' : '';
    nationalId.clear();
    taxId.clear();
    contactName.clear();
    contactPhone.clear();
    setState(() {
      editing = edit;
      kind = edit ? current?.kind ?? 'person' : 'person';
      status = edit ? current?.status ?? 'active' : 'active';
      page = 'form';
    });
  }

  Future<void> open(String id) async {
    final opened = await widget.controller.open(id);
    if (mounted && opened) {
      setState(() => page = 'detail');
    }
  }

  Future<void> save() async {
    if ((kind == 'person' &&
            (first.text.trim().isEmpty ||
                last.text.trim().isEmpty ||
                phone.text.trim().isEmpty)) ||
        (kind == 'organization' &&
            (organization.text.trim().isEmpty ||
                (!editing &&
                    (contactName.text.trim().isEmpty ||
                        contactPhone.text.trim().isEmpty))))) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Semantics(
            liveRegion: true,
            child: Text(customerCopy(context, CustomerCopy.requiredFields)),
          ),
        ),
      );
      return;
    }
    final saved = await widget.controller.saveCustomer(
      {
        'kind': kind,
        'status': status,
        'firstName': first.text,
        'lastName': last.text,
        'organizationName': organization.text,
        'phone': phone.text,
        'email': email.text,
        if (!editing || nationalId.text.isNotEmpty)
          'nationalId': nationalId.text,
        if (!editing || taxId.text.isNotEmpty) 'taxId': taxId.text,
      },
      existing: editing ? widget.controller.selected : null,
      contact: kind == 'organization' && !editing
          ? {
              'fullName': contactName.text,
              'phone': contactPhone.text,
              'isPrimary': true,
            }
          : null,
    );
    if (mounted && saved) setState(() => page = 'detail');
  }

  Future<void> contactDialog({int? index}) async {
    final contact =
        index == null ? null : widget.controller.selected!.contacts[index];
    final name = TextEditingController(text: contact?.fullName ?? '');
    final number = TextEditingController(text: contact?.phone ?? '');
    final mail = TextEditingController(text: contact?.email ?? '');
    var primary = contact?.isPrimary ?? false;
    final route = DialogRoute<Map<String, Object?>>(
      context: context,
      builder: (context) => StatefulBuilder(
        builder: (context, refresh) => AlertDialog(
          title: Text(customerCopy(context, CustomerCopy.contact)),
          content: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                TextField(
                  controller: name,
                  decoration: InputDecoration(
                      labelText:
                          customerCopy(context, CustomerCopy.nameRequired)),
                ),
                TextField(
                  controller: number,
                  decoration: InputDecoration(
                      labelText:
                          customerCopy(context, CustomerCopy.phoneRequired)),
                ),
                TextField(
                  controller: mail,
                  decoration: InputDecoration(
                      labelText: customerCopy(context, CustomerCopy.email)),
                ),
                CheckboxListTile(
                  title:
                      Text(customerCopy(context, CustomerCopy.primaryContact)),
                  value: primary,
                  onChanged: (value) => refresh(() => primary = value ?? false),
                ),
              ],
            ),
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.pop(context),
              child: Text(customerCopy(context, CustomerCopy.cancel)),
            ),
            TextButton(
              onPressed: () {
                if (name.text.trim().isNotEmpty &&
                    number.text.trim().isNotEmpty) {
                  Navigator.pop(context, {
                    'fullName': name.text,
                    'phone': number.text,
                    'email': mail.text,
                    'isPrimary': primary,
                  });
                }
              },
              child: Text(customerCopy(context, CustomerCopy.save)),
            ),
          ],
        ),
      ),
    );
    final revision = contextRevision;
    contactRoute = route;
    final result = await Navigator.of(context).push(route);
    await route.completed;
    if (identical(contactRoute, route)) contactRoute = null;
    name.dispose();
    number.dispose();
    mail.dispose();
    if (mounted && revision == contextRevision && result != null) {
      await widget.controller.saveContact(result, existing: contact);
    }
  }

  @override
  Widget build(BuildContext context) => ListenableBuilder(
        listenable: widget.controller,
        builder: (context, _) {
          final c = widget.controller;
          final selected = c.selected;
          return Scaffold(
            appBar: AppBar(
              title: Text(customerCopy(context, CustomerCopy.customers)),
              bottom: PreferredSize(
                preferredSize: Size.fromHeight(
                    MediaQuery.textScalerOf(context).scale(20) * 2 + 8),
                child: ActiveContextHeader(
                    tenant: c.tenantName, location: c.locationName),
              ),
              leading: BackButton(
                onPressed: () {
                  if (page == 'list') {
                    Navigator.pop(context);
                  } else {
                    setState(() => page = 'list');
                    c.search(search.text);
                  }
                },
              ),
            ),
            body: ListView(
              key: const ValueKey('customer-list-scroll'),
              padding: const EdgeInsets.all(16),
              children: [
                if (c.busy) const LinearProgressIndicator(),
                if (c.error != null)
                  Semantics(
                      liveRegion: true,
                      child: Text(
                          customerCopy(
                              context,
                              switch (c.error!) {
                                CustomerError.contextRequired =>
                                  CustomerCopy.contextRequired,
                                CustomerError.forbidden =>
                                  CustomerCopy.forbidden,
                                CustomerError.conflict => CustomerCopy.conflict,
                                CustomerError.sessionExpired =>
                                  CustomerCopy.sessionExpired,
                                CustomerError.unavailable =>
                                  CustomerCopy.unavailable
                              }),
                          style: const TextStyle(color: Colors.red))),
                if (page == 'list') ...[
                  TextField(
                    controller: search,
                    decoration: InputDecoration(
                      labelText:
                          customerCopy(context, CustomerCopy.searchNamePhone),
                    ),
                    onSubmitted: c.search,
                  ),
                  TextButton(
                    onPressed: () => c.search(search.text),
                    child: Text(customerCopy(context, CustomerCopy.search)),
                  ),
                  TextButton(
                    onPressed: () => form(),
                    child:
                        Text(customerCopy(context, CustomerCopy.newCustomer)),
                  ),
                  for (final customer in c.items)
                    ListTile(
                      title: Text(customer.name),
                      subtitle: Text(customer.phone ?? ''),
                      onTap: () => open(customer.id),
                    ),
                  Wrap(
                      crossAxisAlignment: WrapCrossAlignment.center,
                      children: [
                        TextButton(
                            onPressed:
                                c.busy || c.offset == 0 ? null : c.previousPage,
                            child: Text(
                                customerCopy(context, CustomerCopy.previous))),
                        Text(
                            '${customerCopy(context, CustomerCopy.page)} ${c.offset ~/ 25 + 1}'),
                        TextButton(
                            onPressed: c.busy || c.items.length < 25
                                ? null
                                : c.nextPage,
                            child:
                                Text(customerCopy(context, CustomerCopy.next))),
                      ]),
                ] else if (page == 'detail' && selected != null) ...[
                  Text(
                    selected.name,
                    style: Theme.of(context).textTheme.headlineSmall,
                  ),
                  Text(selected.phone ?? ''),
                  Text(selected.email ?? ''),
                  if (widget.historyAction case final action?)
                    action(selected.id, selected.name),
                  TextButton(
                    onPressed: () => form(edit: true),
                    child:
                        Text(customerCopy(context, CustomerCopy.editCustomer)),
                  ),
                  Text(customerCopy(context, CustomerCopy.contacts)),
                  for (var i = 0; i < selected.contacts.length; i++)
                    ListTile(
                      title: Text(selected.contacts[i].fullName),
                      subtitle: Text(
                        '${selected.contacts[i].phone}${selected.contacts[i].isPrimary ? ' · ${customerCopy(context, CustomerCopy.primary)}' : ''}',
                      ),
                      onTap: () => contactDialog(index: i),
                    ),
                  TextButton(
                    onPressed: () => contactDialog(),
                    child: Text(customerCopy(context, CustomerCopy.addContact)),
                  ),
                ] else if (page == 'form') ...[
                  Semantics(
                    label: customerCopy(context, CustomerCopy.customerStatus),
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
                      onChanged: (value) => setState(() => status = value!),
                    ),
                  ),
                  Semantics(
                    label: customerCopy(context, CustomerCopy.customerType),
                    child: DropdownButton<String>(
                      value: kind,
                      items: [
                        DropdownMenuItem(
                          value: 'person',
                          child:
                              Text(customerCopy(context, CustomerCopy.person)),
                        ),
                        DropdownMenuItem(
                          value: 'organization',
                          child: Text(
                              customerCopy(context, CustomerCopy.organization)),
                        ),
                      ],
                      onChanged: (value) => setState(() => kind = value!),
                    ),
                  ),
                  if (kind == 'person') ...[
                    TextField(
                      controller: first,
                      decoration: InputDecoration(
                          labelText: customerCopy(
                              context, CustomerCopy.firstNameRequired)),
                    ),
                    TextField(
                      controller: last,
                      decoration: InputDecoration(
                          labelText: customerCopy(
                              context, CustomerCopy.lastNameRequired)),
                    ),
                  ] else
                    TextField(
                      controller: organization,
                      decoration: InputDecoration(
                        labelText: customerCopy(
                            context, CustomerCopy.organizationNameRequired),
                      ),
                    ),
                  TextField(
                    controller: phone,
                    decoration: InputDecoration(
                      labelText: customerCopy(
                          context,
                          kind == 'person'
                              ? CustomerCopy.phoneRequired
                              : CustomerCopy.phone),
                    ),
                  ),
                  TextField(
                    controller: email,
                    decoration: InputDecoration(
                        labelText: customerCopy(context, CustomerCopy.email)),
                  ),
                  TextField(
                    controller: nationalId,
                    decoration: InputDecoration(
                      labelText: customerCopy(
                          context, CustomerCopy.nationalIdOptional),
                    ),
                  ),
                  TextField(
                    controller: taxId,
                    decoration: InputDecoration(
                      labelText:
                          customerCopy(context, CustomerCopy.taxIdOptional),
                    ),
                  ),
                  if (kind == 'organization' && !editing) ...[
                    TextField(
                      controller: contactName,
                      decoration: InputDecoration(
                        labelText: customerCopy(
                            context, CustomerCopy.primaryNameRequired),
                      ),
                    ),
                    TextField(
                      controller: contactPhone,
                      decoration: InputDecoration(
                        labelText: customerCopy(
                            context, CustomerCopy.primaryPhoneRequired),
                      ),
                    ),
                  ],
                  TextButton(
                    onPressed: () => c.findSuggestions(
                      kind == 'person' ? phone.text : organization.text,
                    ),
                    child:
                        Text(customerCopy(context, CustomerCopy.checkMatches)),
                  ),
                  if (c.suggestions.isNotEmpty)
                    Text(customerCopy(context, CustomerCopy.possibleMatches)),
                  for (final match in c.suggestions)
                    ListTile(
                      title: Text(match.name),
                      subtitle: Text(match.phone ?? ''),
                      onTap: () => open(match.id),
                    ),
                  TextButton(
                    onPressed: c.busy ? null : save,
                    child: Text(customerCopy(context, CustomerCopy.save)),
                  ),
                ],
              ],
            ),
          );
        },
      );
}

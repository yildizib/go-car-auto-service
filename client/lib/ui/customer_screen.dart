import 'package:material_ui/material_ui.dart';

import '../ui_service/customer_controller.dart';
import 'shell.dart';

class CustomerScreen extends StatefulWidget {
  const CustomerScreen({super.key, required this.controller});
  final CustomerController controller;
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
        const SnackBar(content: Text('Complete the required fields')),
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
          title: const Text('Contact'),
          content: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                TextField(
                  controller: name,
                  decoration: const InputDecoration(labelText: 'Name *'),
                ),
                TextField(
                  controller: number,
                  decoration: const InputDecoration(labelText: 'Phone *'),
                ),
                TextField(
                  controller: mail,
                  decoration: const InputDecoration(labelText: 'Email'),
                ),
                CheckboxListTile(
                  title: const Text('Primary contact'),
                  value: primary,
                  onChanged: (value) => refresh(() => primary = value ?? false),
                ),
              ],
            ),
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.pop(context),
              child: const Text('Cancel'),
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
              child: const Text('Save'),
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
              title: const Text('Customers'),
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
                  Text(c.error!, style: const TextStyle(color: Colors.red)),
                if (page == 'list') ...[
                  TextField(
                    controller: search,
                    decoration: const InputDecoration(
                      labelText: 'Search name or phone',
                    ),
                    onSubmitted: c.search,
                  ),
                  TextButton(
                    onPressed: () => c.search(search.text),
                    child: const Text('Search'),
                  ),
                  TextButton(
                    onPressed: () => form(),
                    child: const Text('New customer'),
                  ),
                  for (final customer in c.items)
                    ListTile(
                      title: Text(customer.name),
                      subtitle: Text(customer.phone ?? ''),
                      onTap: () => open(customer.id),
                    ),
                  Row(children: [
                    TextButton(
                        onPressed:
                            c.busy || c.offset == 0 ? null : c.previousPage,
                        child: const Text('Previous')),
                    Text('Page ${c.offset ~/ 25 + 1}'),
                    TextButton(
                        onPressed:
                            c.busy || c.items.length < 25 ? null : c.nextPage,
                        child: const Text('Next')),
                  ]),
                ] else if (page == 'detail' && selected != null) ...[
                  Text(
                    selected.name,
                    style: Theme.of(context).textTheme.headlineSmall,
                  ),
                  Text(selected.phone ?? ''),
                  Text(selected.email ?? ''),
                  TextButton(
                    onPressed: () => form(edit: true),
                    child: const Text('Edit customer'),
                  ),
                  const Text('Contacts'),
                  for (var i = 0; i < selected.contacts.length; i++)
                    ListTile(
                      title: Text(selected.contacts[i].fullName),
                      subtitle: Text(
                        '${selected.contacts[i].phone}${selected.contacts[i].isPrimary ? ' · Primary' : ''}',
                      ),
                      onTap: () => contactDialog(index: i),
                    ),
                  TextButton(
                    onPressed: () => contactDialog(),
                    child: const Text('Add contact'),
                  ),
                ] else if (page == 'form') ...[
                  DropdownButton<String>(
                    value: status,
                    items: const [
                      DropdownMenuItem(value: 'active', child: Text('Active')),
                      DropdownMenuItem(
                          value: 'inactive', child: Text('Inactive')),
                    ],
                    onChanged: (value) => setState(() => status = value!),
                  ),
                  DropdownButton<String>(
                    value: kind,
                    items: const [
                      DropdownMenuItem(value: 'person', child: Text('Person')),
                      DropdownMenuItem(
                        value: 'organization',
                        child: Text('Organization'),
                      ),
                    ],
                    onChanged: (value) => setState(() => kind = value!),
                  ),
                  if (kind == 'person') ...[
                    TextField(
                      controller: first,
                      decoration:
                          const InputDecoration(labelText: 'First name *'),
                    ),
                    TextField(
                      controller: last,
                      decoration:
                          const InputDecoration(labelText: 'Last name *'),
                    ),
                  ] else
                    TextField(
                      controller: organization,
                      decoration: const InputDecoration(
                        labelText: 'Organization name *',
                      ),
                    ),
                  TextField(
                    controller: phone,
                    decoration: InputDecoration(
                      labelText: kind == 'person' ? 'Phone *' : 'Phone',
                    ),
                  ),
                  TextField(
                    controller: email,
                    decoration: const InputDecoration(labelText: 'Email'),
                  ),
                  TextField(
                    controller: nationalId,
                    decoration: const InputDecoration(
                      labelText: 'National ID (optional)',
                    ),
                  ),
                  TextField(
                    controller: taxId,
                    decoration: const InputDecoration(
                      labelText: 'Tax ID (optional)',
                    ),
                  ),
                  if (kind == 'organization' && !editing) ...[
                    TextField(
                      controller: contactName,
                      decoration: const InputDecoration(
                        labelText: 'Primary contact name *',
                      ),
                    ),
                    TextField(
                      controller: contactPhone,
                      decoration: const InputDecoration(
                        labelText: 'Primary contact phone *',
                      ),
                    ),
                  ],
                  TextButton(
                    onPressed: () => c.findSuggestions(
                      kind == 'person' ? phone.text : organization.text,
                    ),
                    child: const Text('Check possible matches'),
                  ),
                  if (c.suggestions.isNotEmpty)
                    const Text('Possible matches — no records are merged'),
                  for (final match in c.suggestions)
                    ListTile(
                      title: Text(match.name),
                      subtitle: Text(match.phone ?? ''),
                      onTap: () => open(match.id),
                    ),
                  TextButton(
                    onPressed: c.busy ? null : save,
                    child: const Text('Save'),
                  ),
                ],
              ],
            ),
          );
        },
      );
}

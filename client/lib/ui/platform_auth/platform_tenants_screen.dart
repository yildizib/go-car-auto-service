import 'package:material_ui/material_ui.dart';

import '../../ui_service/platform_tenants_controller.dart';

final platformTenantsRouteObserver = RouteObserver<ModalRoute<void>>();

class PlatformTenantsScreen extends StatefulWidget {
  const PlatformTenantsScreen(
      {super.key, required this.controller, this.showSupport = false});
  final PlatformTenantsController controller;
  final bool showSupport;
  @override
  State<PlatformTenantsScreen> createState() => _PlatformTenantsScreenState();
}

class _PlatformTenantsScreenState extends State<PlatformTenantsScreen>
    with RouteAware {
  final name = TextEditingController(),
      location = TextEditingController(),
      login = TextEditingController(),
      admin = TextEditingController();
  String locale = 'en';
  @override
  void initState() {
    super.initState();
    widget.controller.load();
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    final route = ModalRoute.of(context);
    if (route != null) platformTenantsRouteObserver.subscribe(this, route);
  }

  @override
  void didPushNext() {
    widget.controller.clear();
    name.clear();
    location.clear();
    login.clear();
    admin.clear();
    setState(() => locale = 'en');
  }

  @override
  void didPopNext() {
    widget.controller.load();
  }

  @override
  void dispose() {
    platformTenantsRouteObserver.unsubscribe(this);
    widget.controller.clear(notify: false);
    name.dispose();
    location.dispose();
    login.dispose();
    admin.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => ListenableBuilder(
        listenable: widget.controller,
        builder: (context, _) {
          final c = widget.controller;
          return ListView(
            padding: const EdgeInsets.all(24),
            children: [
              const Text('Tenants', style: TextStyle(fontSize: 24)),
              if (widget.showSupport)
                TextButton(
                    onPressed: () =>
                        Navigator.pushNamed(context, '/platform/support'),
                    child: const Text('Support sessions')),
              if (c.loading) const LinearProgressIndicator(),
              if (c.error != null) Text(c.error!),
              TextButton(
                onPressed: c.loading ? null : () => c.load(),
                child: const Text('Refresh'),
              ),
              Row(children: [
                TextButton(
                  onPressed: c.loading || c.offset == 0
                      ? null
                      : () => c.load(c.offset - 25),
                  child: const Text('Previous'),
                ),
                Text('Page ${c.offset ~/ 25 + 1}'),
                TextButton(
                  onPressed:
                      c.loading || c.items.length < 25 || c.offset >= 1000000
                          ? null
                          : () => c.load(c.offset + 25),
                  child: const Text('Next'),
                ),
              ]),
              for (final tenant in c.items)
                ListTile(
                  title: Text(tenant.name),
                  subtitle: Text(tenant.status),
                  onTap: c.loading ? null : () => c.detail(tenant.id),
                ),
              if (c.selected != null)
                Text(
                    'Selected: ${c.selected!.name} (${c.selected!.id})\nStatus: ${c.selected!.status}\nDefault locale: ${c.selected!.locale}'),
              if (c.temporaryPassword != null) ...[
                const Text(
                  'Transfer this temporary password securely. It will not be shown again.',
                ),
                SelectableText(c.temporaryPassword!),
                ElevatedButton(
                  onPressed: c.acknowledge,
                  child: const Text('Handoff complete'),
                ),
              ] else ...[
                const Text('Provision tenant and first administrator'),
                TextField(
                  controller: name,
                  decoration: const InputDecoration(labelText: 'Tenant name'),
                ),
                TextField(
                  controller: location,
                  decoration:
                      const InputDecoration(labelText: 'Initial location'),
                ),
                TextField(
                  controller: login,
                  decoration: const InputDecoration(
                    labelText: 'Administrator login',
                  ),
                ),
                TextField(
                  controller: admin,
                  decoration: const InputDecoration(
                    labelText: 'Administrator name',
                  ),
                ),
                DropdownButton<String>(
                  value: locale,
                  items: const [
                    DropdownMenuItem(value: 'en', child: Text('English')),
                    DropdownMenuItem(value: 'tr', child: Text('Türkçe')),
                    DropdownMenuItem(value: 'es', child: Text('Español')),
                  ],
                  onChanged: (value) =>
                      setState(() => locale = value ?? locale),
                ),
                ElevatedButton(
                  onPressed: c.loading
                      ? null
                      : () => c.create({
                            'name': name.text,
                            'locationName': location.text,
                            'adminLogin': login.text,
                            'adminName': admin.text,
                            'defaultLocale': locale,
                          }),
                  child: const Text('Provision'),
                ),
              ],
            ],
          );
        },
      );
}

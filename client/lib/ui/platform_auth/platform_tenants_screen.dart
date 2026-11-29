import 'package:material_ui/material_ui.dart';

import '../../ui_service/platform_tenants_controller.dart';
import '../localized_copy.dart';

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
              Text(copy(context, Copy.tenants),
                  style: const TextStyle(fontSize: 24)),
              if (widget.showSupport)
                TextButton(
                    onPressed: () =>
                        Navigator.pushNamed(context, '/platform/support'),
                    child: Text(copy(context, Copy.supportSessions))),
              if (c.loading) const LinearProgressIndicator(),
              if (c.error != null)
                Semantics(
                    liveRegion: true,
                    child: Text(platformErrorCopy(context, c.error!))),
              TextButton(
                onPressed: c.loading ? null : () => c.load(),
                child: Text(copy(context, Copy.refresh)),
              ),
              Wrap(crossAxisAlignment: WrapCrossAlignment.center, children: [
                TextButton(
                  onPressed: c.loading || c.offset == 0
                      ? null
                      : () => c.load(c.offset - 25),
                  child: Text(copy(context, Copy.previous)),
                ),
                Text('${copy(context, Copy.page)} ${c.offset ~/ 25 + 1}'),
                TextButton(
                  onPressed:
                      c.loading || c.items.length < 25 || c.offset >= 1000000
                          ? null
                          : () => c.load(c.offset + 25),
                  child: Text(copy(context, Copy.next)),
                ),
              ]),
              for (final tenant in c.items)
                ListTile(
                  title: Text(tenant.name),
                  subtitle: Text(statusCopy(context, tenant.status)),
                  onTap: c.loading ? null : () => c.detail(tenant.id),
                ),
              if (c.selected != null)
                Text(
                    '${copy(context, Copy.selected)}: ${c.selected!.name} (${c.selected!.id})\n${copy(context, Copy.status)}: ${statusCopy(context, c.selected!.status)}\n${copy(context, Copy.defaultLocale)}: ${c.selected!.locale}'),
              if (c.temporaryPassword != null) ...[
                Text(copy(context, Copy.temporaryHandoff)),
                SelectableText(c.temporaryPassword!),
                ElevatedButton(
                  onPressed: c.acknowledge,
                  child: Text(copy(context, Copy.handoffComplete)),
                ),
              ] else ...[
                Text(copy(context, Copy.provisionTitle)),
                TextField(
                  controller: name,
                  decoration: InputDecoration(
                      labelText: copy(context, Copy.tenantName)),
                ),
                TextField(
                  controller: location,
                  decoration: InputDecoration(
                      labelText: copy(context, Copy.initialLocation)),
                ),
                TextField(
                  controller: login,
                  decoration: InputDecoration(
                    labelText: copy(context, Copy.adminLogin),
                  ),
                ),
                TextField(
                  controller: admin,
                  decoration: InputDecoration(
                    labelText: copy(context, Copy.adminName),
                  ),
                ),
                Semantics(
                    label: copy(context, Copy.defaultLocale),
                    child: DropdownButton<String>(
                      value: locale,
                      items: const [
                        DropdownMenuItem(value: 'en', child: Text('English')),
                        DropdownMenuItem(value: 'tr', child: Text('Türkçe')),
                        DropdownMenuItem(value: 'es', child: Text('Español')),
                      ],
                      onChanged: (value) =>
                          setState(() => locale = value ?? locale),
                    )),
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
                  child: Text(copy(context, Copy.provision)),
                ),
              ],
            ],
          );
        },
      );
}

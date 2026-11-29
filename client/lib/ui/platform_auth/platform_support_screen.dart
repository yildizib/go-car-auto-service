import 'package:material_ui/material_ui.dart';
import '../../ui_service/platform_support_controller.dart';
import 'platform_tenants_screen.dart';

class PlatformSupportScreen extends StatefulWidget {
  const PlatformSupportScreen({super.key, required this.controller});
  final PlatformSupportController controller;
  @override
  State<PlatformSupportScreen> createState() => _PlatformSupportScreenState();
}

class _PlatformSupportScreenState extends State<PlatformSupportScreen>
    with RouteAware {
  final reason = TextEditingController();
  int duration = 30;
  int _routeGeneration = 0;
  bool _covered = false;
  Object? _confirmSession;
  @override
  void initState() {
    super.initState();
    widget.controller.addListener(_contextChanged);
    _load();
  }

  void _contextChanged() {
    if (!identical(_confirmSession, widget.controller.selected)) {
      _confirmSession = null;
    }
  }

  Future<void> _load() async {
    final routeGeneration = _routeGeneration;
    final generation = widget.controller.generation;
    await widget.controller.loadTenants();
    if (!mounted ||
        _covered ||
        routeGeneration != _routeGeneration ||
        generation != widget.controller.generation) {
      return;
    }
    await widget.controller.load();
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    final route = ModalRoute.of(context);
    if (route != null) platformTenantsRouteObserver.subscribe(this, route);
  }

  @override
  void didPushNext() {
    _covered = true;
    _routeGeneration++;
    _confirmSession = null;
    widget.controller.clear();
    reason.clear();
  }

  @override
  void didPopNext() {
    _covered = false;
    _load();
  }

  @override
  void dispose() {
    _routeGeneration++;
    platformTenantsRouteObserver.unsubscribe(this);
    widget.controller.removeListener(_contextChanged);
    widget.controller.clear(notify: false);
    reason.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => Scaffold(
        appBar: AppBar(title: const Text('Read-only support')),
        body: ListenableBuilder(
            listenable: widget.controller,
            builder: (context, _) {
              final c = widget.controller;
              final s = c.selected;
              if (!identical(_confirmSession, s)) _confirmSession = null;
              return ListView(padding: const EdgeInsets.all(24), children: [
                const Text('Support reads are read-only and audited.'),
                if (c.loading) const LinearProgressIndicator(),
                if (c.error != null) Text(c.error!),
                const Text('Tenant'),
                for (final tenant in c.tenants)
                  ListTile(
                      title: Text(tenant.name),
                      selected: c.tenantId == tenant.id,
                      onTap: c.loading
                          ? null
                          : () {
                              c.chooseTenant(tenant.id);
                              c.load();
                            }),
                Row(children: [
                  TextButton(
                      onPressed: c.loading || c.tenantOffset == 0
                          ? null
                          : () => c.loadTenants(c.tenantOffset - 25),
                      child: const Text('Previous tenants')),
                  TextButton(
                      onPressed: c.loading ||
                              c.tenants.length < 25 ||
                              c.tenantOffset >= 1000000
                          ? null
                          : () => c.loadTenants(c.tenantOffset + 25),
                      child: const Text('Next tenants')),
                ]),
                Text('Selected tenant: ${c.tenantId ?? 'none'}'),
                TextField(
                    controller: reason,
                    enabled: !c.loading,
                    maxLength: 1000,
                    decoration: const InputDecoration(labelText: 'Reason')),
                Wrap(spacing: 8, children: [
                  for (final minutes in [1, 15, 30, 60])
                    ChoiceChip(
                        label: Text('$minutes minutes'),
                        selected: duration == minutes,
                        onSelected: c.loading
                            ? null
                            : (_) => setState(() => duration = minutes)),
                ]),
                ElevatedButton(
                    onPressed: c.loading
                        ? null
                        : () async {
                            final routeGeneration = _routeGeneration;
                            final previous = c.selected;
                            await c.open(reason.text, duration);
                            if (mounted &&
                                !_covered &&
                                routeGeneration == _routeGeneration &&
                                c.selected != null &&
                                !identical(previous, c.selected) &&
                                c.error == null) {
                              reason.clear();
                            }
                          },
                    child: const Text('Start support session')),
                Row(children: [
                  TextButton(
                      onPressed: c.loading ? null : () => c.load(),
                      child: const Text('Refresh sessions')),
                  TextButton(
                      onPressed: c.loading || c.offset == 0
                          ? null
                          : () => c.load(c.offset - 25),
                      child: const Text('Previous sessions')),
                  TextButton(
                      onPressed: c.loading ||
                              c.sessions.length < 25 ||
                              c.offset >= 1000000
                          ? null
                          : () => c.load(c.offset + 25),
                      child: const Text('Next sessions')),
                ]),
                for (final session in c.sessions)
                  ListTile(
                      title:
                          Text('Tenant ${session.tenantId}: ${session.reason}'),
                      subtitle: Text(
                          'Expires ${session.expiresAt.toLocal()}${session.ended ? ' · Ended' : session.expired(DateTime.now()) ? ' · Expired' : ''}'),
                      selected: s?.id == session.id,
                      onTap: c.loading ? null : () => c.chooseSession(session)),
                if (s != null) ...[
                  Text('Session ${s.id} · Tenant ${s.tenantId}'),
                  Text('Reason: ${s.reason}'),
                  Text('Expires: ${s.expiresAt.toLocal()}'),
                  if (s.ended) const Text('Ended'),
                  if (s.expired(DateTime.now())) const Text('Expired'),
                  ElevatedButton(
                      onPressed:
                          c.loading || s.ended || s.expired(DateTime.now())
                              ? null
                              : c.readSummary,
                      child: const Text('Read audited summary')),
                  TextButton(
                      onPressed:
                          c.loading || s.ended || s.expired(DateTime.now())
                              ? null
                              : () => setState(() => _confirmSession = s),
                      child: const Text('End support session')),
                  if (identical(_confirmSession, s)) ...[
                    Text('End support session ${s.id}?'),
                    TextButton(
                        onPressed: () => setState(() => _confirmSession = null),
                        child: const Text('Cancel')),
                    TextButton(
                        onPressed:
                            c.loading || s.ended || s.expired(DateTime.now())
                                ? null
                                : () {
                                    if (identical(c.selected, s)) c.end();
                                    setState(() => _confirmSession = null);
                                  },
                        child: const Text('End session')),
                  ],
                ],
                if (c.summary case final summary?) ...[
                  const Text('Audited tenant summary'),
                  Text('${summary.name} (${summary.id})'),
                  Text('Status: ${summary.status}'),
                  Text('Default locale: ${summary.locale}'),
                ],
              ]);
            }),
      );
}

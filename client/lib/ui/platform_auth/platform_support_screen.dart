import 'package:material_ui/material_ui.dart';
import '../../ui_service/platform_support_controller.dart';
import 'platform_tenants_screen.dart';
import '../localized_copy.dart';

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
        appBar: AppBar(title: Text(copy(context, Copy.supportTitle))),
        body: ListenableBuilder(
            listenable: widget.controller,
            builder: (context, _) {
              final c = widget.controller;
              final s = c.selected;
              if (!identical(_confirmSession, s)) _confirmSession = null;
              return ListView(padding: const EdgeInsets.all(24), children: [
                Text(copy(context, Copy.supportNotice)),
                if (c.loading) const LinearProgressIndicator(),
                if (c.error != null)
                  Semantics(
                      liveRegion: true,
                      child: Text(platformErrorCopy(context, c.error!))),
                Text(copy(context, Copy.tenant)),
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
                Wrap(children: [
                  TextButton(
                      onPressed: c.loading || c.tenantOffset == 0
                          ? null
                          : () => c.loadTenants(c.tenantOffset - 25),
                      child: Text(copy(context, Copy.previousTenants))),
                  TextButton(
                      onPressed: c.loading ||
                              c.tenants.length < 25 ||
                              c.tenantOffset >= 1000000
                          ? null
                          : () => c.loadTenants(c.tenantOffset + 25),
                      child: Text(copy(context, Copy.nextTenants))),
                ]),
                Text(
                    '${copy(context, Copy.selectedTenant)}: ${c.tenantId ?? copy(context, Copy.none)}'),
                TextField(
                    controller: reason,
                    enabled: !c.loading,
                    maxLength: 1000,
                    decoration:
                        InputDecoration(labelText: copy(context, Copy.reason))),
                Wrap(spacing: 8, children: [
                  for (final minutes in [1, 15, 30, 60])
                    ChoiceChip(
                        label: Text('$minutes ${copy(context, Copy.minutes)}'),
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
                    child: Text(copy(context, Copy.startSupport))),
                Wrap(children: [
                  TextButton(
                      onPressed: c.loading ? null : () => c.load(),
                      child: Text(copy(context, Copy.refreshSessions))),
                  TextButton(
                      onPressed: c.loading || c.offset == 0
                          ? null
                          : () => c.load(c.offset - 25),
                      child: Text(copy(context, Copy.previousSessions))),
                  TextButton(
                      onPressed: c.loading ||
                              c.sessions.length < 25 ||
                              c.offset >= 1000000
                          ? null
                          : () => c.load(c.offset + 25),
                      child: Text(copy(context, Copy.nextSessions))),
                ]),
                for (final session in c.sessions)
                  ListTile(
                      title: Text(
                          '${copy(context, Copy.tenant)} ${session.tenantId}: ${session.reason}'),
                      subtitle: Text(
                          '${copy(context, Copy.expires)} ${session.expiresAt.toLocal()}${session.ended ? ' · ${copy(context, Copy.ended)}' : session.expired(DateTime.now()) ? ' · ${copy(context, Copy.expired)}' : ''}'),
                      selected: s?.id == session.id,
                      onTap: c.loading ? null : () => c.chooseSession(session)),
                if (s != null) ...[
                  Text(
                      '${copy(context, Copy.session)} ${s.id} · ${copy(context, Copy.tenant)} ${s.tenantId}'),
                  Text('${copy(context, Copy.reason)}: ${s.reason}'),
                  Text(
                      '${copy(context, Copy.expires)}: ${s.expiresAt.toLocal()}'),
                  if (s.ended) Text(copy(context, Copy.ended)),
                  if (s.expired(DateTime.now()))
                    Text(copy(context, Copy.expired)),
                  ElevatedButton(
                      onPressed:
                          c.loading || s.ended || s.expired(DateTime.now())
                              ? null
                              : c.readSummary,
                      child: Text(copy(context, Copy.readSummary))),
                  TextButton(
                      onPressed:
                          c.loading || s.ended || s.expired(DateTime.now())
                              ? null
                              : () => setState(() => _confirmSession = s),
                      child: Text(copy(context, Copy.endSupport))),
                  if (identical(_confirmSession, s)) ...[
                    Text('${copy(context, Copy.confirmEnd)} ${s.id}?'),
                    TextButton(
                        onPressed: () => setState(() => _confirmSession = null),
                        child: Text(copy(context, Copy.cancel))),
                    TextButton(
                        onPressed:
                            c.loading || s.ended || s.expired(DateTime.now())
                                ? null
                                : () {
                                    if (identical(c.selected, s)) c.end();
                                    setState(() => _confirmSession = null);
                                  },
                        child: Text(copy(context, Copy.endSession))),
                  ],
                ],
                if (c.summary case final summary?) ...[
                  Text(copy(context, Copy.auditedSummary)),
                  Text('${summary.name} (${summary.id})'),
                  Text(
                      '${copy(context, Copy.status)}: ${statusCopy(context, summary.status)}'),
                  Text(
                      '${copy(context, Copy.defaultLocale)}: ${summary.locale}'),
                ],
              ]);
            }),
      );
}

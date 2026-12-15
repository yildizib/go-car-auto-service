import 'package:material_ui/material_ui.dart';

import '../ui_service/shell_controller.dart';
import '../ui_service/tenant_administration_controller.dart';
import '../ui_service/tenant_trash_controller.dart' show TrashKind;
import 'business_copy.dart';
import 'localized_copy.dart';
import 'visit_copy.dart';

class ActiveContextHeader extends StatelessWidget {
  const ActiveContextHeader({
    super.key,
    required this.tenant,
    required this.location,
  });
  final String tenant;
  final String location;

  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.symmetric(horizontal: 16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              '${copy(context, Copy.tenant)}: $tenant',
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
            ),
            Text(
              '${copy(context, Copy.location)}: $location',
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
            ),
          ],
        ),
      );
}

class Shell extends StatelessWidget {
  const Shell({
    super.key,
    required this.controller,
    this.content,
    this.signedOutContent,
    this.onPlatformSignOut,
    this.onChangeLocation,
    this.onSignOut,
    this.showTemplates = false,
    this.administration,
    this.showVehicles = false,
    this.showAudit = false,
    this.showTrash = false,
    this.showAppointments = false,
    this.showIntake = false,
    this.showVisits = false,
  });
  final ShellController controller;
  final Widget? content;
  final Widget? signedOutContent;
  final VoidCallback? onPlatformSignOut;
  final VoidCallback? onChangeLocation;
  final VoidCallback? onSignOut;
  final bool showTemplates;
  final TenantAdministrationController? administration;
  final bool showVehicles;
  final bool showAudit;
  final bool showTrash;
  final bool showAppointments;
  final bool showIntake;
  final bool showVisits;

  bool _allows(String key) => administration?.allows(key) ?? true;

  @override
  Widget build(BuildContext context) => ListenableBuilder(
        listenable: Listenable.merge([
          controller,
          if (administration != null) administration!,
        ]),
        builder: (context, _) {
          final title = controller.isPlatform
              ? copy(context, Copy.platformAdmin)
              : 'Go Electric';
          return Scaffold(
            appBar: AppBar(
              title: Text(title),
              actions: [
                if (controller.isPlatform &&
                    controller.hasSession &&
                    onPlatformSignOut != null)
                  IconButton(
                    onPressed: onPlatformSignOut,
                    tooltip: copy(context, Copy.signOut),
                    icon: const Icon(Icons.logout),
                  ),
                if (controller.hasSession && onChangeLocation != null)
                  IconButton(
                    onPressed: onChangeLocation,
                    icon: const Icon(Icons.swap_horiz),
                    tooltip: copy(context, Copy.changeContext),
                  ),
                if (controller.hasSession && onSignOut != null)
                  IconButton(
                    onPressed: onSignOut,
                    icon: const Icon(Icons.logout),
                    tooltip: copy(context, Copy.signOut),
                  ),
              ],
              bottom: controller.hasSession && !controller.isPlatform
                  ? PreferredSize(
                      preferredSize: Size.fromHeight(
                        MediaQuery.textScalerOf(context).scale(20) * 2 + 8,
                      ),
                      child: ActiveContextHeader(
                        tenant: controller.tenant ?? '—',
                        location: controller.location ?? '—',
                      ),
                    )
                  : null,
            ),
            body: switch (controller.state) {
              ShellState.loading => const Center(
                  child: CircularProgressIndicator(),
                ),
              ShellState.signedOut => signedOutContent ??
                  Center(child: Text(copy(context, Copy.signInUnavailable))),
              ShellState.error => Center(
                  child: Semantics(
                    liveRegion: true,
                    child: Text(copy(context, Copy.loadSessionFailed)),
                  ),
                ),
              ShellState.forbidden => Center(
                  child: Semantics(
                    liveRegion: true,
                    child: Text(copy(context, Copy.forbidden)),
                  ),
                ),
              ShellState.empty => Center(
                  child: Text(copy(context, Copy.nothingToShow)),
                ),
              ShellState.ready => content ??
                  LayoutBuilder(
                    builder: (context, constraints) {
                      final content = Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          if (controller.isPlatform)
                            Text(copy(context, Copy.platformUnavailable)),
                          if (!controller.isPlatform) ...[
                            if (_allows('user.manage'))
                              TextButton(
                                onPressed: () =>
                                    Navigator.pushNamed(context, '/users'),
                                child: Text(copy(context, Copy.tenantUsers)),
                              ),
                            if (_allows('customer.read'))
                              TextButton(
                                onPressed: () =>
                                    Navigator.pushNamed(context, '/customers'),
                                child: Text(copy(context, Copy.customers)),
                              ),
                            if (showVehicles && _allows('vehicle.read'))
                              TextButton(
                                onPressed: () =>
                                    Navigator.pushNamed(context, '/vehicles'),
                                child: Text(copy(context, Copy.vehicles)),
                              ),
                            if (showAppointments && _allows('appointment.read'))
                              TextButton(
                                onPressed: () => Navigator.pushNamed(
                                    context, '/appointments'),
                                child: Text(copy(context, Copy.appointments)),
                              ),
                            if (showAppointments &&
                                _allows('appointment.read') &&
                                administration?.allows('appointment.create') ==
                                    true)
                              TextButton(
                                onPressed: () => Navigator.pushNamed(
                                  context,
                                  '/appointments/new',
                                ),
                                child: Text(
                                  appointmentCopy(
                                    context,
                                    AppointmentCopy.create,
                                  ),
                                ),
                              ),
                            if (showVisits && _allows('visit.read'))
                              TextButton(
                                onPressed: () =>
                                    Navigator.pushNamed(context, '/visits'),
                                child:
                                    Text(visitCopy(context, VisitCopy.visits)),
                              ),
                            if (showTemplates && _allows('template.manage'))
                              TextButton(
                                onPressed: () =>
                                    Navigator.pushNamed(context, '/templates'),
                                child: Text(copy(context, Copy.templates)),
                              ),
                            if (administration != null) ...[
                              if (administration!.loading)
                                const LinearProgressIndicator(),
                              if (administration!.error)
                                TextButton(
                                  onPressed: administration!.refreshAccess,
                                  child: Text(
                                    copy(context, Copy.retryPermissions),
                                  ),
                                ),
                              if (_allows('role.manage'))
                                TextButton(
                                  onPressed: () =>
                                      Navigator.pushNamed(context, '/roles'),
                                  child: Text(copy(context, Copy.roles)),
                                ),
                              if (_allows('location.manage'))
                                TextButton(
                                  onPressed: () => Navigator.pushNamed(
                                      context, '/locations'),
                                  child: Text(copy(context, Copy.locations)),
                                ),
                              if (_allows('tenant.settings'))
                                TextButton(
                                  onPressed: () =>
                                      Navigator.pushNamed(context, '/settings'),
                                  child:
                                      Text(copy(context, Copy.tenantSettings)),
                                ),
                            ],
                            if (showAudit && _allows('audit.read'))
                              TextButton(
                                onPressed: () =>
                                    Navigator.pushNamed(context, '/audit'),
                                child:
                                    Text(copy(context, Copy.auditInspection)),
                              ),
                            if (showTrash &&
                                administration?.allows('trash.read') == true &&
                                TrashKind.values.any(
                                  (kind) => kind.permissions.every(_allows),
                                ))
                              TextButton(
                                onPressed: () =>
                                    Navigator.pushNamed(context, '/trash'),
                                child: Text(copy(context, Copy.trash)),
                              ),
                            if (showIntake &&
                                _allows('visit.create') &&
                                _allows('customer.read') &&
                                _allows('vehicle.read'))
                              TextButton(
                                onPressed: () =>
                                    Navigator.pushNamed(context, '/intake'),
                                child: Text(copy(context, Copy.intakeFlow)),
                              ),
                          ],
                        ],
                      );
                      return constraints.maxWidth >= 800
                          ? Row(
                              children: [
                                SizedBox(
                                  width: 160,
                                  child: Center(
                                    child: Text(copy(context, Copy.home)),
                                  ),
                                ),
                                Expanded(
                                  child: Padding(
                                    padding: const EdgeInsets.all(24),
                                    child:
                                        SingleChildScrollView(child: content),
                                  ),
                                ),
                              ],
                            )
                          : Padding(
                              padding: const EdgeInsets.all(16),
                              child: SingleChildScrollView(child: content),
                            );
                    },
                  ),
            },
          );
        },
      );
}

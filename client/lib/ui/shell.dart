import 'package:material_ui/material_ui.dart';

import '../ui_service/shell_controller.dart';
import '../ui_service/tenant_administration_controller.dart';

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
            Text('Tenant: $tenant',
                maxLines: 1, overflow: TextOverflow.ellipsis),
            Text(
              'Location: $location',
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
    this.showAppointments = false,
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
  final bool showAppointments;

  bool _allows(String key) => administration?.allows(key) ?? true;

  @override
  Widget build(BuildContext context) => ListenableBuilder(
        listenable: Listenable.merge(
            [controller, if (administration != null) administration!]),
        builder: (context, _) {
          final title =
              controller.isPlatform ? 'Platform administration' : 'Go Electric';
          return Scaffold(
            appBar: AppBar(
              title: Text(title),
              actions: [
                if (controller.isPlatform &&
                    controller.hasSession &&
                    onPlatformSignOut != null)
                  IconButton(
                    onPressed: onPlatformSignOut,
                    tooltip: 'Sign out',
                    icon: const Icon(Icons.logout),
                  ),
                if (controller.hasSession && onChangeLocation != null)
                  IconButton(
                    onPressed: onChangeLocation,
                    icon: const Icon(Icons.swap_horiz),
                    tooltip: "Change tenant or location",
                  ),
                if (controller.hasSession && onSignOut != null)
                  IconButton(
                    onPressed: onSignOut,
                    icon: const Icon(Icons.logout),
                    tooltip: "Sign out",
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
                  const Center(child: Text('Sign in is not available yet.')),
              ShellState.error => const Center(
                  child: Text('Unable to load the session.'),
                ),
              ShellState.forbidden => const Center(
                  child: Text('Access forbidden.'),
                ),
              ShellState.empty => const Center(child: Text('Nothing to show.')),
              ShellState.ready => content ??
                  LayoutBuilder(
                    builder: (context, constraints) {
                      final content = Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            controller.isPlatform
                                ? 'Platform workflows are not available yet.'
                                : 'Service workflows are not available yet.',
                          ),
                          if (!controller.isPlatform) ...[
                            if (_allows('user.manage'))
                              TextButton(
                                onPressed: () =>
                                    Navigator.pushNamed(context, '/users'),
                                child: const Text('Tenant users'),
                              ),
                            if (_allows('customer.read'))
                              TextButton(
                                onPressed: () =>
                                    Navigator.pushNamed(context, '/customers'),
                                child: const Text('Customers'),
                              ),
                            if (showVehicles && _allows('vehicle.read'))
                              TextButton(
                                onPressed: () =>
                                    Navigator.pushNamed(context, '/vehicles'),
                                child: const Text('Vehicles'),
                              ),
                            if (showAppointments && _allows('appointment.read'))
                              TextButton(
                                onPressed: () => Navigator.pushNamed(
                                    context, '/appointments'),
                                child: const Text('Appointments'),
                              ),
                            if (showTemplates && _allows('template.manage'))
                              TextButton(
                                onPressed: () =>
                                    Navigator.pushNamed(context, '/templates'),
                                child: const Text('Maintenance templates'),
                              ),
                            if (administration != null) ...[
                              if (administration!.loading)
                                const LinearProgressIndicator(),
                              if (administration!.error)
                                TextButton(
                                  onPressed: administration!.refreshAccess,
                                  child: const Text('Retry permissions'),
                                ),
                              if (_allows('role.manage'))
                                TextButton(
                                  onPressed: () =>
                                      Navigator.pushNamed(context, '/roles'),
                                  child: const Text('Roles'),
                                ),
                              if (_allows('location.manage'))
                                TextButton(
                                  onPressed: () => Navigator.pushNamed(
                                      context, '/locations'),
                                  child: const Text('Locations'),
                                ),
                              if (_allows('tenant.settings'))
                                TextButton(
                                  onPressed: () =>
                                      Navigator.pushNamed(context, '/settings'),
                                  child: const Text('Tenant settings'),
                                ),
                            ],
                            if (showAudit && _allows('audit.read'))
                              TextButton(
                                onPressed: () =>
                                    Navigator.pushNamed(context, '/audit'),
                                child: const Text('Audit inspection'),
                              ),
                            TextButton(
                              onPressed: () => Navigator.pushNamed(
                                context,
                                '/appointments/new',
                              ),
                              child: const Text('Appointment flow'),
                            ),
                            TextButton(
                              onPressed: () =>
                                  Navigator.pushNamed(context, '/intake'),
                              child: const Text('Intake flow'),
                            ),
                          ],
                        ],
                      );
                      return constraints.maxWidth >= 800
                          ? Row(
                              children: [
                                const SizedBox(
                                  width: 160,
                                  child: Center(child: Text('Home')),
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

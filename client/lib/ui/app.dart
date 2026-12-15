import 'package:material_ui/material_ui.dart';

import '../ui_service/shell_controller.dart';
import '../ui_service/staff_auth_controller.dart';
import '../ui_service/platform_auth_controller.dart';
import 'platform_auth/platform_login.dart';
import 'platform_auth/platform_tenants_screen.dart';
import '../ui_service/platform_tenants_controller.dart';
import '../ui_service/platform_support_controller.dart';
import 'platform_auth/platform_support_screen.dart';
import '../ui_service/staff_context_controller.dart';
import '../ui_service/template_controller.dart';
import 'templates.dart';
import 'staff_flow.dart';
import 'shell.dart';
import 'staff_auth_screen.dart';
import 'staff_context_screen.dart';
import 'workflow.dart';
import '../ui_service/tenant_users_controller.dart';
import 'tenant_users_screen.dart';
import '../ui_service/customer_controller.dart';
import 'customer_screen.dart';
import '../ui_service/tenant_administration_controller.dart';
import 'tenant_administration_screen.dart';
import '../ui_service/vehicle_controller.dart';
import 'vehicle_screen.dart';
import '../ui_service/audit_controller.dart';
import '../ui_service/tenant_trash_controller.dart';
import 'audit_screen.dart';
import 'tenant_trash_screen.dart';
import '../ui_service/appointment_controller.dart';
import 'appointment_screen.dart';
import 'business_copy.dart';
import 'localized_copy.dart';
import '../ui_service/intake_controller.dart';
import 'intake_screen.dart';
import '../ui_service/visit_controller.dart';
import '../ui_service/visit_media_controller.dart';
import 'visit_screen.dart';
import '../ui_service/service_history_controller.dart';
import 'service_history_screen.dart';

/// A presentation route contract; the server remains the authorization boundary.
class AppDestination {
  const AppDestination({required this.requiresSession, required this.builder});
  final bool requiresSession;
  final WidgetBuilder builder;
}

class FoundationApp extends StatelessWidget {
  const FoundationApp({
    super.key,
    required this.controller,
    this.staffAuth,
    this.platformAuth,
    this.platformTenants,
    this.platformSupport,
    this.staffContext,
    this.tenantUsers,
    this.customers,
    this.vehicles,
    this.appointments,
    this.intake,
    this.visits,
    this.serviceHistory,
    this.visitMedia,
    this.templates,
    this.administration,
    this.audit,
    this.trash,
    this.destinations = const {},
  });
  final ShellController controller;
  final StaffAuthController? staffAuth;
  final PlatformAuthController? platformAuth;
  final PlatformTenantsController? platformTenants;
  final PlatformSupportController? platformSupport;
  final StaffContextController? staffContext;
  final TenantUsersControllerFactory? tenantUsers;
  final CustomerController? customers;
  final VehicleController? vehicles;
  final AppointmentController? appointments;
  final IntakeController? intake;
  final VisitController? visits;
  final ServiceHistoryControllerFactory? serviceHistory;
  final VisitMediaController? visitMedia;
  final TemplateController? templates;
  final TenantAdministrationController? administration;
  final AuditController? audit;
  final TenantTrashController? trash;

  /// Additional product routes must declare whether they require a session.
  final Map<String, AppDestination> destinations;

  @override
  Widget build(BuildContext context) {
    Widget? signedOut() => controller.isPlatform
        ? (platformAuth == null
            ? null
            : PlatformLogin(controller: platformAuth!))
        : (staffAuth == null ? null : StaffAuthScreen(controller: staffAuth!));
    void signOut() {
      platformTenants?.clear();
      platformSupport?.clear();
      platformAuth?.signOut();
    }

    AppDestination appointmentDestination({bool startInCreate = false}) =>
        AppDestination(
          requiresSession: true,
          builder: (_) => ListenableBuilder(
            listenable: Listenable.merge([administration]),
            builder: (context, _) {
              final canRead =
                  administration?.allows('appointment.read') ?? true;
              final canCreate =
                  administration?.allows('appointment.create') ?? false;
              if (canRead && (!startInCreate || canCreate)) {
                return AppointmentScreen(
                  controller: appointments!,
                  administration: administration,
                  startInCreate: startInCreate,
                  showIntake: intake != null,
                  onChangeLocation: staffContext?.start,
                  onSignOut: staffAuth?.signOut,
                );
              }
              return Shell(
                controller: controller,
                onChangeLocation: staffContext?.start,
                onSignOut: staffAuth?.signOut,
                content: Center(
                  child: administration?.loading == true
                      ? const CircularProgressIndicator()
                      : Semantics(
                          liveRegion: true,
                          child: Text(
                            appointmentCopy(
                              context,
                              AppointmentCopy.accessUnavailable,
                            ),
                          ),
                        ),
                ),
              );
            },
          ),
        );

    Widget historyAction(HistorySubjectKind kind, String id, String name) {
      final factory = serviceHistory;
      final access = administration;
      if (factory == null || access == null) return const SizedBox.shrink();
      return ListenableBuilder(
        listenable: access,
        builder: (context, _) {
          final related =
              kind == HistorySubjectKind.customer ? 'vehicle' : 'customer';
          if (!access.allows('history.read') ||
              !access.allows('${kind.name}.read') ||
              !(access.allows('visit.read') ||
                  access.allows('$related.read'))) {
            return const SizedBox.shrink();
          }
          return TextButton(
            onPressed: () {
              final history = factory.create((kind: kind, id: id));
              Navigator.of(context).push(
                MaterialPageRoute<void>(
                  builder: (_) => ServiceHistoryScreen(
                    controller: history,
                    administration: access,
                    subjectName: name,
                    createMaintenance: visits?.hasMaintenance == true
                        ? (id) => visits!.createMaintenancePanel(id, false)
                        : null,
                  ),
                ),
              );
            },
            child: Text(serviceHistoryTitle(context)),
          );
        },
      );
    }

    final routes = <String, AppDestination>{
      ...destinations,
      if (controller.isPlatform && platformSupport != null)
        '/platform/support': AppDestination(
          requiresSession: true,
          builder: (_) => PlatformSupportScreen(controller: platformSupport!),
        ),
      if (!controller.isPlatform) ...{
        if (administration != null) ...{
          '/roles': AppDestination(
            requiresSession: true,
            builder: (_) => TenantRolesScreen(
              controller: administration!,
              shell: controller,
              onChangeLocation: staffContext?.start,
              onSignOut: staffAuth?.signOut,
            ),
          ),
          '/locations': AppDestination(
            requiresSession: true,
            builder: (_) => TenantLocationsScreen(
              controller: administration!,
              shell: controller,
              onChangeLocation: staffContext?.start,
              onSignOut: staffAuth?.signOut,
            ),
          ),
          '/settings': AppDestination(
            requiresSession: true,
            builder: (_) => TenantSettingsScreen(
              controller: administration!,
              shell: controller,
              onChangeLocation: staffContext?.start,
              onSignOut: staffAuth?.signOut,
            ),
          ),
        },
        if (tenantUsers != null)
          '/users': AppDestination(
            requiresSession: true,
            builder: (_) => _TenantUsersEntry(factory: tenantUsers!),
          ),
        if (customers != null)
          '/customers': AppDestination(
            requiresSession: true,
            builder: (_) => CustomerScreen(
              controller: customers!,
              historyAction: (id, name) =>
                  historyAction(HistorySubjectKind.customer, id, name),
            ),
          ),
        if (vehicles != null)
          '/vehicles': AppDestination(
            requiresSession: true,
            builder: (_) => VehicleScreen(
              controller: vehicles!,
              administration: administration,
              historyAction: (id, name) =>
                  historyAction(HistorySubjectKind.vehicle, id, name),
              onChangeLocation: staffContext?.start,
              onSignOut: staffAuth?.signOut,
            ),
          ),
        if (appointments != null) ...{
          '/appointments': appointmentDestination(),
          '/appointments/new': appointmentDestination(startInCreate: true),
        },
        if (visits != null)
          '/visits': AppDestination(
            requiresSession: true,
            builder: (context) => VisitScreen(
              controller: visits!,
              media: visitMedia,
              administration: administration,
              initialId: ModalRoute.of(context)?.settings.arguments as String?,
              onChangeLocation: staffContext?.start,
              onSignOut: staffAuth?.signOut,
            ),
          ),
        if (templates != null)
          '/templates': AppDestination(
            requiresSession: true,
            builder: (_) => TemplateScreen(
              controller: templates!,
              shell: controller,
              onChangeLocation: staffContext?.start,
              onSignOut: staffAuth?.signOut,
            ),
          ),
        if (audit != null)
          '/audit': AppDestination(
            requiresSession: true,
            builder: (_) => AuditScreen(
              controller: audit!,
              shell: controller,
              onChangeLocation: staffContext?.start,
              onSignOut: staffAuth?.signOut,
            ),
          ),
        if (trash != null && administration != null)
          '/trash': AppDestination(
            requiresSession: true,
            builder: (_) => TenantTrashScreen(
              controller: trash!,
              administration: administration!,
              shell: controller,
              onChangeLocation: staffContext?.start,
              onSignOut: staffAuth?.signOut,
            ),
          ),
        '/intake': AppDestination(
          requiresSession: true,
          builder: (context) => intake == null
              ? WorkflowScreen(
                  controller: controller,
                  definition: WorkflowDefinition(
                    title: copy(context, Copy.intake),
                    steps: [
                      copy(context, Copy.customerVehicle),
                      copy(context, Copy.intakeDetails),
                      copy(context, Copy.review),
                    ],
                  ),
                )
              : IntakeScreen(
                  controller: intake!,
                  administration: administration,
                  customers: customers,
                  vehicles: vehicles,
                  showVisits: visits != null,
                  appointmentId:
                      ModalRoute.of(context)?.settings.arguments as String?,
                ),
        ),
      },
      '/': AppDestination(
        requiresSession: false,
        builder: (_) => staffAuth != null && staffContext != null
            ? StaffFlow(
                auth: staffAuth!,
                contextController: staffContext!,
                showTemplates: templates != null,
                administration: administration,
                showVehicles: vehicles != null,
                showAudit: audit != null,
                showTrash: trash != null,
                showAppointments: appointments != null,
                showIntake: intake != null,
                showVisits: visits != null,
                shell: controller,
              )
            : Shell(
                controller: controller,
                content: platformTenants == null
                    ? null
                    : PlatformTenantsScreen(
                        controller: platformTenants!,
                        showSupport: platformSupport != null,
                      ),
                signedOutContent: signedOut(),
                onPlatformSignOut: signOut,
              ),
      ),
      '/home': AppDestination(
        requiresSession: true,
        builder: (_) =>
            Shell(controller: controller, onPlatformSignOut: signOut),
      ),
    };
    return MaterialApp(
      navigatorObservers: [platformTenantsRouteObserver],
      supportedLocales: const [Locale('en'), Locale('tr'), Locale('es')],
      localizationsDelegates: GlobalMaterialLocalizations.delegates,
      onGenerateRoute: (settings) {
        final destination = routes[settings.name];
        if (destination == null) return null;
        return MaterialPageRoute<void>(
          settings: settings,
          builder: (context) {
            final guarded = ListenableBuilder(
              listenable: Listenable.merge([
                controller,
                if (staffAuth != null) staffAuth!,
                if (staffContext != null) staffContext!,
              ]),
              builder: (context, _) =>
                  destination.requiresSession && !controller.hasSession
                      ? staffAuth != null && staffContext != null
                          ? staffAuth!.state == StaffAuthView.ready
                              ? Scaffold(
                                  appBar: AppBar(
                                    title: const Text('Go Electric'),
                                    actions: [
                                      IconButton(
                                        onPressed: staffAuth!.signOut,
                                        icon: const Icon(Icons.logout),
                                        tooltip: copy(context, Copy.signOut),
                                      ),
                                    ],
                                  ),
                                  body: StaffContextScreen(
                                    controller: staffContext!,
                                  ),
                                )
                              : StaffAuthScreen(controller: staffAuth!)
                          : Shell(
                              controller: controller,
                              signedOutContent: signedOut(),
                              onPlatformSignOut: signOut,
                            )
                      : destination.builder(context),
            );
            if (destination.requiresSession &&
                !controller.isPlatform &&
                staffAuth != null &&
                staffContext != null) {
              return _StaffRouteEntry(
                controller: staffContext!,
                child: guarded,
              );
            }
            return guarded;
          },
        );
      },
    );
  }
}

class _TenantUsersEntry extends StatefulWidget {
  const _TenantUsersEntry({required this.factory});
  final TenantUsersControllerFactory factory;
  @override
  State<_TenantUsersEntry> createState() => _TenantUsersEntryState();
}

class _TenantUsersEntryState extends State<_TenantUsersEntry> {
  late final TenantUsersController users = widget.factory.create();

  @override
  void dispose() {
    users.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => TenantUsersScreen(controller: users);
}

/// Do not build protected content until the current selection is revalidated.
class _StaffRouteEntry extends StatefulWidget {
  const _StaffRouteEntry({required this.controller, required this.child});
  final StaffContextController controller;
  final Widget child;

  @override
  State<_StaffRouteEntry> createState() => _StaffRouteEntryState();
}

class _StaffRouteEntryState extends State<_StaffRouteEntry> {
  bool checking = true;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) async {
      if (!mounted) return;
      await widget.controller.revalidate();
      if (mounted) setState(() => checking = false);
    });
  }

  @override
  Widget build(BuildContext context) => checking
      ? const Scaffold(body: Center(child: CircularProgressIndicator()))
      : widget.child;
}

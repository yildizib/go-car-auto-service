import 'package:material_ui/material_ui.dart';

import '../ui_service/shell_controller.dart';
import '../ui_service/staff_auth_controller.dart';
import '../ui_service/staff_context_controller.dart';
import '../ui_service/tenant_administration_controller.dart';
import 'shell.dart';
import 'staff_auth_screen.dart';
import 'staff_context_screen.dart';
import 'localized_copy.dart';

class StaffFlow extends StatefulWidget {
  const StaffFlow({
    super.key,
    required this.auth,
    required this.contextController,
    required this.shell,
    this.showTemplates = false,
    this.showVehicles = false,
    this.showAudit = false,
    this.showTrash = false,
    this.showAppointments = false,
    this.showIntake = false,
    this.showVisits = false,
    this.administration,
  });
  final StaffAuthController auth;
  final StaffContextController contextController;
  final ShellController shell;
  final bool showTemplates;
  final TenantAdministrationController? administration;
  final bool showVehicles;
  final bool showAudit;
  final bool showTrash;
  final bool showAppointments;
  final bool showIntake;
  final bool showVisits;
  @override
  State<StaffFlow> createState() => _StaffFlowState();
}

class _StaffFlowState extends State<StaffFlow> with WidgetsBindingObserver {
  bool started = false;
  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    widget.auth.addListener(_authChanged);
    widget.contextController.addListener(_contextChanged);
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted) _authChanged();
    });
  }

  void _authChanged() {
    if (widget.auth.state == StaffAuthView.ready) {
      if (!started) {
        started = true;
        widget.contextController.start();
      }
    } else if (started) {
      started = false;
      widget.contextController.reset();
      widget.shell.clearStaffSelection();
    }
    if (mounted) setState(() {});
  }

  void _contextChanged() {
    final selection = widget.contextController.selection;
    if (selection == null) {
      if (widget.shell.hasSession) widget.shell.clearStaffSelection();
    } else {
      widget.shell.applyStaffSelection(
        selection.tenant.name,
        selection.location.name,
      );
    }
    if (mounted) setState(() {});
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed &&
        widget.contextController.selection != null) {
      widget.contextController.revalidate();
    }
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    widget.auth.removeListener(_authChanged);
    widget.contextController.removeListener(_contextChanged);
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    if (widget.auth.state != StaffAuthView.ready) {
      return StaffAuthScreen(controller: widget.auth);
    }
    if (widget.contextController.state != StaffContextView.ready) {
      return Scaffold(
        appBar: AppBar(
          title: const Text('Go Electric'),
          actions: [
            IconButton(
              onPressed: widget.auth.signOut,
              icon: const Icon(Icons.logout),
              tooltip: copy(context, Copy.signOut),
            ),
          ],
        ),
        body: StaffContextScreen(controller: widget.contextController),
      );
    }
    return Shell(
      controller: widget.shell,
      showTemplates: widget.showTemplates,
      showVehicles: widget.showVehicles,
      showAudit: widget.showAudit,
      showTrash: widget.showTrash,
      showAppointments: widget.showAppointments,
      showIntake: widget.showIntake,
      showVisits: widget.showVisits,
      administration: widget.administration,
      onChangeLocation: widget.contextController.start,
      onSignOut: widget.auth.signOut,
    );
  }
}
